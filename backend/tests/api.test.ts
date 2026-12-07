import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { newDb } from "pg-mem";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/migrate.js";
import type { Db } from "../src/db.js";

let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  const db = new Pool() as unknown as Db;
  await runMigrations(db);
  app = createApp(db);
});

async function signup(email = "abhi@example.com") {
  const res = await request(app).post("/api/auth/register").send({ name: "Abhi", email, password: "secret123" });
  expect(res.status).toBe(201);
  return { Authorization: `Bearer ${res.body.token}` };
}

describe("auth", () => {
  it("registers, logs in and returns the current user", async () => {
    await signup();
    const login = await request(app).post("/api/auth/login").send({ email: "ABHI@example.com", password: "secret123" });
    expect(login.status).toBe(200);
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${login.body.token}`);
    expect(me.body.user.email).toBe("abhi@example.com");
  });

  it("rejects a wrong password and a duplicate email", async () => {
    await signup();
    expect((await request(app).post("/api/auth/login").send({ email: "abhi@example.com", password: "nope" })).status).toBe(401);
    expect((await request(app).post("/api/auth/register").send({ name: "X", email: "abhi@example.com", password: "secret123" })).status).toBe(409);
  });

  it("validates input with field-level errors", async () => {
    const res = await request(app).post("/api/auth/register").send({ name: "", email: "bad", password: "123" });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { field: string }) => d.field).sort()).toEqual(["email", "name", "password"]);
  });

  it("protects application routes", async () => {
    expect((await request(app).get("/api/applications")).status).toBe(401);
  });
});

describe("applications", () => {
  it("creates, lists, filters, updates and deletes", async () => {
    const auth = await signup();
    const created = await request(app).post("/api/applications").set(auth)
      .send({ company: "Acme", role: "Backend Engineer", applied_on: "2026-12-01", job_url: "https://acme.dev/jobs/1" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ company: "Acme", status: "applied", applied_on: "2026-12-01" });
    await request(app).post("/api/applications").set(auth).send({ company: "Globex", role: "SDE", status: "wishlist" });

    expect((await request(app).get("/api/applications").set(auth)).body.items).toHaveLength(2);
    const wish = await request(app).get("/api/applications?status=wishlist").set(auth);
    expect(wish.body.items.map((a: { company: string }) => a.company)).toEqual(["Globex"]);

    const upd = await request(app).patch(`/api/applications/${created.body.id}`).set(auth).send({ status: "interview" });
    expect(upd.body.status).toBe("interview");
    expect((await request(app).delete(`/api/applications/${created.body.id}`).set(auth)).status).toBe(204);
    expect((await request(app).get(`/api/applications/${created.body.id}`).set(auth)).status).toBe(404);
  });

  it("never shows one user's applications to another", async () => {
    const a = await signup("a@example.com");
    const b = await signup("b@example.com");
    const created = await request(app).post("/api/applications").set(a).send({ company: "Acme", role: "SDE" });
    expect((await request(app).get(`/api/applications/${created.body.id}`).set(b)).status).toBe(404);
    expect((await request(app).patch(`/api/applications/${created.body.id}`).set(b).send({ status: "offer" })).status).toBe(404);
    expect((await request(app).get("/api/applications").set(b)).body.items).toHaveLength(0);
  });

  it("computes stats and the response rate", async () => {
    const auth = await signup();
    for (const status of ["applied", "applied", "interview", "rejected", "wishlist"]) {
      await request(app).post("/api/applications").set(auth).send({ company: "C", role: "R", status });
    }
    const stats = await request(app).get("/api/applications/stats").set(auth);
    expect(stats.body.total).toBe(5);
    expect(stats.body.byStatus.applied).toBe(2);
    expect(stats.body.responseRate).toBe(50); // 2 responses out of 4 sent (wishlist not sent)
  });
});
