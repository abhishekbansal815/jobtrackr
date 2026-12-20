import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { newDb } from "pg-mem";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/migrate.js";
import type { Db } from "../src/db.js";
import { DEMO_EMAIL, DEMO_PASSWORD, ensureFreshDemo } from "../src/demo.js";
import { signToken } from "../src/auth.js";

let db: Db;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  db = new Pool() as unknown as Db;
  await runMigrations(db);
  app = createApp(db);
});

const NOW = new Date("2026-12-15T13:30:00Z"); // 19:00 in India
const count = async (userId: number) =>
  Number((await db.query("SELECT COUNT(*) AS c FROM applications WHERE user_id = $1", [userId])).rows[0].c);

describe("demo seed", () => {
  it("creates the demo user and 25 applications on first use", async () => {
    const { user, reseeded } = await ensureFreshDemo(db, NOW);
    expect(user.email).toBe(DEMO_EMAIL);
    expect(reseeded).toBe(true);
    expect(await count(user.id)).toBe(25);
    const skills = (await db.query("SELECT skills FROM users WHERE id = $1", [user.id])).rows[0].skills;
    expect(skills).toMatch(/TypeScript/);
  });

  it("backdates history: in order, spread over days, never in the future", async () => {
    const { user } = await ensureFreshDemo(db, NOW);
    const { rows } = await db.query(
      `SELECT h.application_id, h.changed_at FROM status_history h
         JOIN applications a ON a.id = h.application_id WHERE a.user_id = $1
       ORDER BY h.application_id, h.id`, [user.id]);
    const byApp = new Map<number, number[]>();
    for (const r of rows) byApp.set(r.application_id, [...(byApp.get(r.application_id) ?? []), new Date(r.changed_at).getTime()]);
    let spansMoreThanADay = 0;
    for (const times of byApp.values()) {
      for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
      expect(Math.max(...times)).toBeLessThan(NOW.getTime());
      if (times[times.length - 1] - times[0] > 86_400_000) spansMoreThanADay++;
    }
    expect(spansMoreThanADay).toBeGreaterThan(8); // the old demo read "same day" everywhere
  });

  it("dates follow-ups and applications relative to today", async () => {
    const { user } = await ensureFreshDemo(db, NOW);
    // Sign the token directly: logging in would rebuild the demo for the real
    // today, and this test pins "today" to NOW.
    const auth = { Authorization: `Bearer ${signToken(user)}` };
    const f = (await request(app).get("/api/applications/follow-ups?today=2026-12-15").set(auth)).body;
    expect(f.overdue.length).toBeGreaterThanOrEqual(2);
    expect(f.dueSoon.length).toBeGreaterThanOrEqual(3);
    const flipkart = (await db.query("SELECT applied_on FROM applications WHERE user_id = $1 AND company = 'Flipkart'", [user.id])).rows[0];
    const applied = flipkart.applied_on instanceof Date ? flipkart.applied_on.toLocaleDateString("en-CA") : String(flipkart.applied_on);
    expect(applied).toBe("2026-12-10");
  });

  it("gives a funnel that narrows at every stage", async () => {
    await ensureFreshDemo(db, NOW);
    const token = (await request(app).post("/api/auth/demo")).body.token;
    const { funnel } = (await request(app).get("/api/applications/analytics?today=2026-12-15")
      .set({ Authorization: `Bearer ${token}` })).body;
    const reached = funnel.map((s: { reached: number }) => s.reached);
    expect(reached[0]).toBe(23); // 25 minus the two still on the wishlist
    for (let i = 1; i < reached.length; i++) expect(reached[i]).toBeLessThanOrEqual(reached[i - 1]);
  });

  it("does not rebuild again within a day", async () => {
    await ensureFreshDemo(db, NOW);
    const again = await ensureFreshDemo(db, new Date(NOW.getTime() + 3 * 3_600_000));
    expect(again.reseeded).toBe(false);
    expect(await count(again.user.id)).toBe(25);
  });

  it("wipes a visitor's changes once the data is a day old", async () => {
    const { user } = await ensureFreshDemo(db, NOW);
    await db.query("DELETE FROM applications WHERE user_id = $1 AND company = 'Razorpay'", [user.id]);
    await db.query("UPDATE users SET skills = 'COBOL' WHERE id = $1", [user.id]);
    const later = await ensureFreshDemo(db, new Date(NOW.getTime() + 25 * 3_600_000));
    expect(later.reseeded).toBe(true);
    expect(await count(user.id)).toBe(25);
    expect((await db.query("SELECT skills FROM users WHERE id = $1", [user.id])).rows[0].skills).toMatch(/TypeScript/);
  });

  it("rebuilds straight away if a visitor deletes everything", async () => {
    const { user } = await ensureFreshDemo(db, NOW);
    await db.query("DELETE FROM applications WHERE user_id = $1", [user.id]);
    const again = await ensureFreshDemo(db, new Date(NOW.getTime() + 60_000));
    expect(again.reseeded).toBe(true);
    expect(await count(user.id)).toBe(25);
  });

  it("never touches other users' data", async () => {
    const other = (await request(app).post("/api/auth/register").send({ name: "Real", email: "real@example.com", password: "secret123" })).body;
    await request(app).post("/api/applications").set({ Authorization: `Bearer ${other.token}` }).send({ company: "Mine", role: "SDE" });
    await ensureFreshDemo(db, NOW);
    await ensureFreshDemo(db, new Date(NOW.getTime() + 25 * 3_600_000));
    expect(await count(other.user.id)).toBe(1);
  });
});

describe("demo endpoints", () => {
  it("POST /api/auth/demo logs in without a password", async () => {
    const res = await request(app).post("/api/auth/demo");
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(DEMO_EMAIL);
    const list = await request(app).get("/api/applications").set({ Authorization: `Bearer ${res.body.token}` });
    expect(list.body.total).toBe(25);
  });

  it("the README login works even on an empty database", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: DEMO_EMAIL, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
  });

  it("the demo user still needs the right password", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: DEMO_EMAIL, password: "wrong" });
    expect(res.status).toBe(401);
  });
});

describe("sessions", () => {
  it("ends a session whose account no longer exists", async () => {
    const { body } = await request(app).post("/api/auth/register").send({ name: "Gone", email: "gone@example.com", password: "secret123" });
    await db.query("DELETE FROM users WHERE id = $1", [body.user.id]);
    const auth = { Authorization: `Bearer ${body.token}` };
    expect((await request(app).get("/api/auth/me").set(auth)).status).toBe(401);
    expect((await request(app).get("/api/applications").set(auth)).status).toBe(401);
  });

  it("rejects a token whose account number now belongs to someone else", async () => {
    // What a database move or reset can cause: same id, different person.
    const { body } = await request(app).post("/api/auth/register").send({ name: "New", email: "new@example.com", password: "secret123" });
    const stale = signToken({ id: body.user.id, email: "old-owner@example.com", name: "Old" });
    const res = await request(app).get("/api/applications").set({ Authorization: `Bearer ${stale}` });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/log in again/i);
  });

  it("refreshes a stale demo for a visitor who is still logged in", async () => {
    const { user } = await ensureFreshDemo(db);
    await db.query("DELETE FROM applications WHERE user_id = $1 AND company = 'Razorpay'", [user.id]);
    await db.query("UPDATE app_state SET value = '1970-01-01T00:00:00.000Z' WHERE key = 'demo_seeded_at'");
    await request(app).get("/api/auth/me").set({ Authorization: `Bearer ${signToken(user)}` }).expect(200);
    expect(await count(user.id)).toBe(25);
  });

  it("leaves a fresh demo alone on page load", async () => {
    const { user } = await ensureFreshDemo(db);
    await db.query("DELETE FROM applications WHERE user_id = $1 AND company = 'Razorpay'", [user.id]);
    await request(app).get("/api/auth/me").set({ Authorization: `Bearer ${signToken(user)}` }).expect(200);
    expect(await count(user.id)).toBe(24); // a visitor's change survives until the daily rebuild
  });
});

describe("auth rate limiting", () => {
  it("does not count checking an existing session against the password-guessing budget", async () => {
    const { token } = (await request(app).post("/api/auth/demo")).body;
    const auth = { Authorization: `Bearer ${token}` };
    // Far more page loads than the 20-per-IP budget the login routes get.
    for (let i = 0; i < 40; i++) {
      expect((await request(app).get("/api/auth/me").set(auth)).status).toBe(200);
    }
  });

  it("still slows down password guessing", async () => {
    const attempt = () => request(app).post("/api/auth/login").send({ email: DEMO_EMAIL, password: "wrong-guess" });
    let sawLimit = false;
    for (let i = 0; i < 25 && !sawLimit; i++) {
      const res = await attempt();
      if (res.status === 429) sawLimit = true;
      else expect(res.status).toBe(401);
    }
    expect(sawLimit).toBe(true);
  });

  it("keeps registering and logging in reachable while someone else is being throttled", async () => {
    // The limiter is per IP, so this only checks the routes still work at all.
    const res = await request(app).post("/api/auth/register")
      .send({ name: "Fresh", email: "fresh@example.com", password: "secret123" });
    expect(res.status).toBe(201);
  });
});
