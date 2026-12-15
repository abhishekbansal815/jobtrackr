/**
 * Integration tests against a real PostgreSQL, which the in-memory pg-mem used
 * by the other tests can't stand in for: it ignores ROLLBACK and row locks, and
 * doesn't run concurrent requests the way a real server does.
 *
 * Skipped unless TEST_DATABASE_URL is set. CI starts a Postgres service for
 * them; locally: TEST_DATABASE_URL=postgres://... npm run test:pg
 * The database is wiped before every test, so never point this at real data.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pg from "pg";
import { createApp } from "../../src/app.js";
import { inTransaction, type Db } from "../../src/db.js";
import { runMigrations } from "../../src/migrate.js";
import { DEMO_EMAIL } from "../../src/demo.js";
import type { Extractor } from "../../src/matcher.js";

const url = process.env.TEST_DATABASE_URL;
const fakeExtractor: Extractor = async () => ({ required: ["TypeScript", "Kafka"], nice_to_have: [] });

describe.skipIf(!url)("real PostgreSQL", () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => { pool = new pg.Pool({ connectionString: url, max: 10 }); });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => {
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await runMigrations(pool as unknown as Db);
    app = createApp(pool as unknown as Db, { extractor: fakeExtractor });
  });

  async function signup(email = "abhi@example.com") {
    const res = await request(app).post("/api/auth/register").send({ name: "Abhi", email, password: "secret123" });
    return { Authorization: `Bearer ${res.body.token}` };
  }

  it("applies every migration once, and a second run is a no-op", async () => {
    const { rows } = await pool.query("SELECT name FROM schema_migrations ORDER BY name");
    expect(rows.map((r) => r.name)).toEqual([
      "001_init.sql", "002_status_history.sql", "003_follow_ups.sql", "004_profile_skills.sql", "005_app_state.sql",
    ]);
    expect(await runMigrations(pool as unknown as Db)).toEqual([]);
  });

  it("rolls a transaction back completely when it fails halfway", async () => {
    await expect(inTransaction(pool as unknown as Db, async (tx) => {
      await tx.query("INSERT INTO users (email, name, password_hash) VALUES ('half@example.com', 'H', 'x')");
      throw new Error("boom");
    })).rejects.toThrow("boom");
    const { rowCount } = await pool.query("SELECT 1 FROM users WHERE email = 'half@example.com'");
    expect(rowCount).toBe(0);
  });

  it("never leaves an application without its first history entry", async () => {
    const auth = await signup();
    // Make the history insert fail, then check the application didn't land on its own.
    await pool.query("ALTER TABLE status_history ADD CONSTRAINT block_wishlist CHECK (to_status <> 'wishlist')");
    const res = await request(app).post("/api/applications").set(auth).send({ company: "Ghost", role: "SDE", status: "wishlist" });
    expect(res.status).toBe(500);
    expect((await pool.query("SELECT 1 FROM applications WHERE company = 'Ghost'")).rowCount).toBe(0);
  });

  it("keeps status history consistent when two edits land at once", async () => {
    const auth = await signup();
    const ids: number[] = [];
    for (let i = 0; i < 8; i++) {
      ids.push((await request(app).post("/api/applications").set(auth).send({ company: `C${i}`, role: "SDE" })).body.id);
    }
    // Two different status changes per application, fired together.
    await Promise.all(ids.flatMap((id) => [
      request(app).patch(`/api/applications/${id}`).set(auth).send({ status: "screening" }),
      request(app).patch(`/api/applications/${id}`).set(auth).send({ status: "interview" }),
    ]));
    for (const id of ids) {
      const { body } = await request(app).get(`/api/applications/${id}/history`).set(auth);
      const steps = body.items as Array<{ from_status: string | null; to_status: string }>;
      expect(steps).toHaveLength(3);
      // Each change must start where the previous one ended; without the row
      // lock both edits could read "applied" and record an impossible chain.
      for (let i = 1; i < steps.length; i++) expect(steps[i].from_status).toBe(steps[i - 1].to_status);
      const current = (await request(app).get(`/api/applications/${id}`).set(auth)).body.status;
      expect(steps[steps.length - 1].to_status).toBe(current);
    }
  });

  it("seeds the demo exactly once when many visitors arrive together", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => request(app).post("/api/auth/demo")));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await pool.query("SELECT 1 FROM users WHERE email = $1", [DEMO_EMAIL])).rowCount).toBe(1);
    const { rows } = await pool.query(
      "SELECT COUNT(*)::int AS n FROM applications a JOIN users u ON u.id = a.user_id WHERE u.email = $1", [DEMO_EMAIL]);
    expect(rows[0].n).toBe(25);
  });

  it("returns DATE columns as plain YYYY-MM-DD strings", async () => {
    const auth = await signup();
    const { body } = await request(app).post("/api/applications").set(auth)
      .send({ company: "Dated", role: "SDE", applied_on: "2026-12-31", next_action: "Call", next_action_on: "2027-01-02" });
    expect(body.applied_on).toBe("2026-12-31");
    expect(body.next_action_on).toBe("2027-01-02");
  });

  it("searches literally, so % and _ are not wildcards", async () => {
    const auth = await signup();
    for (const company of ["100% Remote Co", "Plain Co", "snake_case Labs", "snakeXcase Labs"]) {
      await request(app).post("/api/applications").set(auth).send({ company, role: "SDE" });
    }
    const names = async (q: string) =>
      (await request(app).get(`/api/applications?q=${encodeURIComponent(q)}`).set(auth)).body.items.map((a: { company: string }) => a.company);
    expect(await names("%")).toEqual(["100% Remote Co"]);
    expect(await names("e_c")).toEqual(["snake_case Labs"]);
  });

  it("round-trips a CSV export through import", async () => {
    const auth = await signup();
    await request(app).post("/api/applications").set(auth)
      .send({ company: 'Quote "Co", Ltd', role: "SDE", notes: "line one\nline two", applied_on: "2026-12-01" });
    const csv = (await request(app).get("/api/applications/export.csv").set(auth)).text;
    const other = await signup("other@example.com");
    const imported = await request(app).post("/api/applications/import").set(other).send({ csv });
    expect(imported.body).toMatchObject({ imported: 1, skipped: 0 });
    const item = (await request(app).get("/api/applications").set(other)).body.items[0];
    expect(item).toMatchObject({ company: 'Quote "Co", Ltd', notes: "line one\nline two", applied_on: "2026-12-01" });
  });

  it("computes analytics and follow-ups with real date arithmetic", async () => {
    const auth = await signup();
    const make = async (body: object, path: string[] = []) => {
      const { body: a } = await request(app).post("/api/applications").set(auth).send({ role: "SDE", ...body });
      for (const status of path) await request(app).patch(`/api/applications/${a.id}`).set(auth).send({ status });
    };
    await make({ company: "A", applied_on: "2026-12-07", next_action: "x", next_action_on: "2026-12-10" }, ["screening", "interview"]);
    await make({ company: "B", applied_on: "2026-12-09", next_action: "y", next_action_on: "2026-12-14" });
    await make({ company: "C", applied_on: "2026-11-30", next_action: "z", next_action_on: "2026-12-01" }, ["rejected"]);

    const a = (await request(app).get("/api/applications/analytics?weeks=3&today=2026-12-11").set(auth)).body;
    expect(a.perWeek).toEqual([
      { weekStart: "2026-11-23", count: 0 }, { weekStart: "2026-11-30", count: 1 }, { weekStart: "2026-12-07", count: 2 },
    ]);
    expect(a.funnel.map((s: { reached: number }) => s.reached)).toEqual([3, 1, 1, 0]);

    const f = (await request(app).get("/api/applications/follow-ups?today=2026-12-11").set(auth)).body;
    expect(f.overdue.map((x: { company: string }) => x.company)).toEqual(["A"]);
    expect(f.dueSoon.map((x: { company: string }) => x.company)).toEqual(["B"]); // C is closed
  });

  it("matches a job description against saved skills", async () => {
    const auth = await signup();
    await request(app).put("/api/match/profile").set(auth).send({ skills: "TypeScript, React" });
    const { body } = await request(app).post("/api/match").set(auth).send({ description: "We need TypeScript and Kafka engineers for our team." });
    expect(body.required).toEqual({ have: ["TypeScript"], missing: ["Kafka"] });
  });
});
