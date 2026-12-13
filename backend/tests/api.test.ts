import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { DataType, newDb } from "pg-mem";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/migrate.js";
import type { Db } from "../src/db.js";

let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  const mem = newDb();
  // pg-mem has no STRPOS; Postgres does. Same semantics: 1-based index, 0 when absent.
  mem.public.registerFunction({
    name: "strpos",
    args: [DataType.text, DataType.text],
    returns: DataType.integer,
    implementation: (haystack: string | null, needle: string | null) =>
      haystack == null || needle == null ? null : haystack.indexOf(needle) + 1,
  });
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

  it("searches company and role, case-insensitively", async () => {
    const auth = await signup();
    for (const [company, role] of [["Acme", "Backend Engineer"], ["Globex", "Data Analyst"], ["Initech", "BACKEND Lead"]]) {
      await request(app).post("/api/applications").set(auth).send({ company, role });
    }
    const byRole = await request(app).get("/api/applications?q=backend").set(auth);
    expect(byRole.body.items.map((a: { company: string }) => a.company).sort()).toEqual(["Acme", "Initech"]);
    expect(byRole.body.total).toBe(2);

    const byCompany = await request(app).get("/api/applications?q=GLOB").set(auth);
    expect(byCompany.body.items.map((a: { company: string }) => a.company)).toEqual(["Globex"]);

    expect((await request(app).get("/api/applications?q=nothing-matches").set(auth)).body.items).toHaveLength(0);
  });

  it("treats LIKE wildcards in the search term as literal text", async () => {
    const auth = await signup();
    await request(app).post("/api/applications").set(auth).send({ company: "Acme", role: "SDE" });
    await request(app).post("/api/applications").set(auth).send({ company: "100% Remote Co", role: "SDE" });
    const res = await request(app).get("/api/applications?q=100%25").set(auth);
    expect(res.body.items.map((a: { company: string }) => a.company)).toEqual(["100% Remote Co"]);
  });

  it("pages results and reports the total", async () => {
    const auth = await signup();
    for (let i = 1; i <= 5; i++) {
      await request(app).post("/api/applications").set(auth)
        .send({ company: `C${i}`, role: "SDE", applied_on: `2026-12-0${i}` });
    }
    const first = await request(app).get("/api/applications?limit=2").set(auth);
    expect(first.body).toMatchObject({ total: 5, page: 1, limit: 2, pages: 3 });
    expect(first.body.items.map((a: { company: string }) => a.company)).toEqual(["C5", "C4"]); // newest first

    const last = await request(app).get("/api/applications?limit=2&page=3").set(auth);
    expect(last.body.items.map((a: { company: string }) => a.company)).toEqual(["C1"]);
    expect((await request(app).get("/api/applications?limit=2&page=9").set(auth)).body.items).toHaveLength(0);
  });

  it("combines a status filter with search and paging", async () => {
    const auth = await signup();
    await request(app).post("/api/applications").set(auth).send({ company: "Acme", role: "Backend", status: "interview" });
    await request(app).post("/api/applications").set(auth).send({ company: "Acme", role: "Frontend", status: "applied" });
    const res = await request(app).get("/api/applications?status=interview&q=acme").set(auth);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].role).toBe("Backend");
  });

  it("rejects nonsense paging values", async () => {
    const auth = await signup();
    expect((await request(app).get("/api/applications?page=0").set(auth)).status).toBe(400);
    expect((await request(app).get("/api/applications?limit=abc").set(auth)).status).toBe(400);
    expect((await request(app).get("/api/applications?limit=5000").set(auth)).status).toBe(400);
  });

  it("buckets applications into weeks, including quiet ones", async () => {
    const auth = await signup();
    // 2026-12-07 is a Monday; 2026-12-09 falls in the same week.
    for (const applied_on of ["2026-12-07", "2026-12-09", "2026-11-23"]) {
      await request(app).post("/api/applications").set(auth).send({ company: "C", role: "SDE", applied_on });
    }
    const { body } = await request(app).get("/api/applications/analytics?weeks=4&today=2026-12-11").set(auth);
    // The window ends with the week containing "today" — never a future bar.
    expect(body.perWeek).toEqual([
      { weekStart: "2026-11-16", count: 0 },
      { weekStart: "2026-11-23", count: 1 },
      { weekStart: "2026-11-30", count: 0 },   // a quiet week is a gap, not a missing bar
      { weekStart: "2026-12-07", count: 2 },
    ]);
  });

  it("counts the funnel by stages ever reached, not current status", async () => {
    const auth = await signup();
    const make = async (company: string, path: string[]) => {
      const { body } = await request(app).post("/api/applications").set(auth).send({ company, role: "SDE" });
      for (const status of path) {
        await request(app).patch(`/api/applications/${body.id}`).set(auth).send({ status });
      }
    };
    await make("Went all the way", ["screening", "interview", "offer"]);
    await make("Rejected after interview", ["screening", "interview", "rejected"]);
    await make("Still screening", ["screening"]);
    await make("Never heard back", []);

    const { body } = await request(app).get("/api/applications/analytics?today=2026-12-11").set(auth);
    expect(body.funnel).toEqual([
      { status: "applied", reached: 4 },
      { status: "screening", reached: 3 },
      { status: "interview", reached: 2 },   // counts the one later rejected
      { status: "offer", reached: 1 },
    ]);
  });

  it("counts earlier funnel stages for an application entered part-way through", async () => {
    const auth = await signup();
    // Added straight at interview: its history never mentions applied or screening,
    // but it plainly got that far.
    await request(app).post("/api/applications").set(auth)
      .send({ company: "Straight to interview", role: "SDE", status: "interview" });
    await request(app).post("/api/applications").set(auth)
      .send({ company: "On the list", role: "SDE", status: "wishlist" });

    const { body } = await request(app).get("/api/applications/analytics?today=2026-12-13").set(auth);
    expect(body.funnel).toEqual([
      { status: "applied", reached: 1 },      // not 0 — wishlist is excluded, the interview counts
      { status: "screening", reached: 1 },
      { status: "interview", reached: 1 },
      { status: "offer", reached: 0 },
    ]);
  });

  it("never lets a later funnel stage exceed an earlier one", async () => {
    const auth = await signup();
    for (const status of ["offer", "interview", "screening", "applied", "wishlist", "rejected"]) {
      await request(app).post("/api/applications").set(auth).send({ company: status, role: "SDE", status });
    }
    const { body } = await request(app).get("/api/applications/analytics?today=2026-12-13").set(auth);
    const counts = body.funnel.map((f: { reached: number }) => f.reached);
    expect(counts).toEqual([...counts].sort((a: number, b: number) => b - a));
  });

  it("keeps one user's analytics away from another", async () => {
    const mine = await signup();
    const theirs = await signup("other-analytics@example.com");
    await request(app).post("/api/applications").set(mine)
      .send({ company: "Mine", role: "SDE", applied_on: "2026-12-07" });
    const { body } = await request(app).get("/api/applications/analytics?today=2026-12-11").set(theirs);
    expect(body.perWeek.every((w: { count: number }) => w.count === 0)).toBe(true);
    expect(body.funnel.every((f: { reached: number }) => f.reached === 0)).toBe(true);
  });

  it("exports a CSV with a header and the user's rows", async () => {
    const auth = await signup();
    await request(app).post("/api/applications").set(auth)
      .send({ company: "Acme, Inc", role: "SDE", notes: 'He said "soon"', applied_on: "2026-12-01" });
    const res = await request(app).get("/api/applications/export.csv").set(auth);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="jobtrackr-\d{4}-\d{2}-\d{2}\.csv"/);
    const [header, first] = res.text.split("\r\n");
    expect(header.split(",")).toContain("company");
    expect(first).toContain('"Acme, Inc"');       // comma forced quoting
    expect(first).toContain('"He said ""soon"""'); // quotes doubled
  });

  it("re-imports its own export without losing anything", async () => {
    const source = await signup();
    await request(app).post("/api/applications").set(source)
      .send({ company: "Acme, Inc", role: "Backend Engineer", status: "interview",
              source: "LinkedIn", location: "Remote", applied_on: "2026-12-01",
              next_action: "Call back", next_action_on: "2026-12-20", notes: "line1\nline2" });
    const csv = (await request(app).get("/api/applications/export.csv").set(source)).text;

    const target = await signup("importer@example.com");
    const res = await request(app).post("/api/applications/import").set(target).send({ csv });
    expect(res.body).toMatchObject({ imported: 1, skipped: 0, errors: [] });

    const { body } = await request(app).get("/api/applications").set(target);
    expect(body.items[0]).toMatchObject({
      company: "Acme, Inc", role: "Backend Engineer", status: "interview",
      location: "Remote", applied_on: "2026-12-01", next_action_on: "2026-12-20", notes: "line1\nline2",
    });
  });

  it("imports the good rows and reports the bad ones by line number", async () => {
    const auth = await signup();
    const csv = [
      "company,role,status,applied_on",
      "Good One,SDE,applied,2026-12-01",
      ",SDE,applied,2026-12-01",            // line 3: no company
      "Bad Status,SDE,nonsense,2026-12-01", // line 4: status not in the list
      "Bad Date,SDE,applied,31-12-2026",    // line 5: not an ISO date
      "Good Two,SDE,offer,",                // line 6: blank date is allowed
    ].join("\n");
    const res = await request(app).post("/api/applications/import").set(auth).send({ csv });
    expect(res.body.imported).toBe(2);
    expect(res.body.skipped).toBe(3);
    expect(res.body.errors.map((e: { row: number }) => e.row)).toEqual([3, 4, 5]);
    expect(res.body.errors[0].field).toBe("company");

    const { body } = await request(app).get("/api/applications").set(auth);
    expect(body.items.map((a: { company: string }) => a.company).sort()).toEqual(["Good One", "Good Two"]);
  });

  it("gives imported rows a status timeline like any other application", async () => {
    const auth = await signup();
    await request(app).post("/api/applications/import").set(auth)
      .send({ csv: "company,role,status\nAcme,SDE,screening" });
    const { body: list } = await request(app).get("/api/applications").set(auth);
    const { body: hist } = await request(app).get(`/api/applications/${list.items[0].id}/history`).set(auth);
    expect(hist.items).toEqual([expect.objectContaining({ from_status: null, to_status: "screening" })]);
  });

  it("refuses a file with no company column, no data, or no csv field", async () => {
    const auth = await signup();
    const bad = (csv: string) => request(app).post("/api/applications/import").set(auth).send({ csv });
    expect((await bad("role,status\nSDE,applied")).status).toBe(400);
    expect((await bad("company,role")).status).toBe(400);
    expect((await bad('company,role\n"never closed')).status).toBe(400);
    expect((await request(app).post("/api/applications/import").set(auth).send({})).status).toBe(400);
  });

  it("splits follow-ups into overdue and due soon, relative to the given day", async () => {
    const auth = await signup();
    const make = (company: string, next_action_on: string, status = "applied") =>
      request(app).post("/api/applications").set(auth)
        .send({ company, role: "SDE", status, next_action: "Chase recruiter", next_action_on });
    await make("Late", "2026-12-01");
    await make("Today", "2026-12-10");
    await make("ThisWeek", "2026-12-15");
    await make("FarOff", "2027-01-20");
    await request(app).post("/api/applications").set(auth).send({ company: "NoDate", role: "SDE" });

    const { body } = await request(app).get("/api/applications/follow-ups?today=2026-12-10").set(auth);
    expect(body.today).toBe("2026-12-10");
    expect(body.overdue.map((a: { company: string }) => a.company)).toEqual(["Late"]);
    expect(body.dueSoon.map((a: { company: string }) => a.company)).toEqual(["Today", "ThisWeek"]);
  });

  it("does not chase applications that are already closed", async () => {
    const auth = await signup();
    for (const status of ["rejected", "ghosted", "interview"]) {
      await request(app).post("/api/applications").set(auth)
        .send({ company: status, role: "SDE", status, next_action_on: "2026-12-01" });
    }
    const { body } = await request(app).get("/api/applications/follow-ups?today=2026-12-10").set(auth);
    expect(body.overdue.map((a: { company: string }) => a.company)).toEqual(["interview"]);
  });

  it("keeps follow-ups per user and rejects a malformed day", async () => {
    const mine = await signup();
    const theirs = await signup("other-followups@example.com");
    await request(app).post("/api/applications").set(mine)
      .send({ company: "Mine", role: "SDE", next_action_on: "2026-12-01" });
    const { body } = await request(app).get("/api/applications/follow-ups?today=2026-12-10").set(theirs);
    expect(body.overdue).toHaveLength(0);
    expect((await request(app).get("/api/applications/follow-ups?today=not-a-date").set(mine)).status).toBe(400);
  });

  it("round-trips the next action and clears it when blanked", async () => {
    const auth = await signup();
    const { body: made } = await request(app).post("/api/applications").set(auth)
      .send({ company: "Acme", role: "SDE", next_action: "Send thank-you note", next_action_on: "2026-12-20" });
    expect(made).toMatchObject({ next_action: "Send thank-you note", next_action_on: "2026-12-20" });
    const { body: cleared } = await request(app).patch(`/api/applications/${made.id}`).set(auth)
      .send({ next_action: "", next_action_on: "" });
    expect(cleared.next_action).toBeNull();
    expect(cleared.next_action_on).toBeNull();
  });

  it("starts a timeline when an application is created", async () => {
    const auth = await signup();
    const created = await request(app).post("/api/applications").set(auth)
      .send({ company: "Acme", role: "SDE", status: "wishlist" });
    const { body } = await request(app).get(`/api/applications/${created.body.id}/history`).set(auth);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ from_status: null, to_status: "wishlist" });
    expect(() => new Date(body.items[0].changed_at).toISOString()).not.toThrow();
  });

  it("appends an entry for every status change, oldest first", async () => {
    const auth = await signup();
    const { body: app1 } = await request(app).post("/api/applications").set(auth)
      .send({ company: "Acme", role: "SDE" });
    for (const status of ["screening", "interview", "offer"]) {
      await request(app).patch(`/api/applications/${app1.id}`).set(auth).send({ status });
    }
    const { body } = await request(app).get(`/api/applications/${app1.id}/history`).set(auth);
    expect(body.items.map((h: { to_status: string }) => h.to_status))
      .toEqual(["applied", "screening", "interview", "offer"]);
    expect(body.items[2]).toMatchObject({ from_status: "screening", to_status: "interview" });
  });

  it("does not add a timeline entry when other fields change", async () => {
    const auth = await signup();
    const { body: app1 } = await request(app).post("/api/applications").set(auth)
      .send({ company: "Acme", role: "SDE" });
    await request(app).patch(`/api/applications/${app1.id}`).set(auth).send({ notes: "Recruiter called" });
    await request(app).patch(`/api/applications/${app1.id}`).set(auth).send({ status: "applied" }); // same value
    const { body } = await request(app).get(`/api/applications/${app1.id}/history`).set(auth);
    expect(body.items).toHaveLength(1);
  });

  it("keeps one user's timeline away from another", async () => {
    const mine = await signup();
    const theirs = await signup("someone-else@example.com");
    const { body: app1 } = await request(app).post("/api/applications").set(mine)
      .send({ company: "Acme", role: "SDE" });
    expect((await request(app).get(`/api/applications/${app1.id}/history`).set(theirs)).status).toBe(404);
    expect((await request(app).get("/api/applications/999999/history").set(mine)).status).toBe(404);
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
