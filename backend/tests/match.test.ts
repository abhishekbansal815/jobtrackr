import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { newDb } from "pg-mem";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/migrate.js";
import type { Db } from "../src/db.js";
import {
  compare, ExtractorFailed, ExtractorUnavailable, groqExtractor, hasSkill, type Extractor,
} from "../src/matcher.js";

describe("hasSkill", () => {
  it("matches whole words only", () => {
    expect(hasSkill("Java, Spring Boot", "Java")).toBe(true);
    expect(hasSkill("JavaScript and React", "Java")).toBe(false);
    expect(hasSkill("I write C# daily", "C")).toBe(false);
    expect(hasSkill("C++ and Rust", "C++")).toBe(true);
  });

  it("understands common aliases in both directions", () => {
    expect(hasSkill("Node, Postgres, k8s", "Node.js")).toBe(true);
    expect(hasSkill("Node, Postgres, k8s", "PostgreSQL")).toBe(true);
    expect(hasSkill("Node, Postgres, k8s", "Kubernetes")).toBe(true);
    expect(hasSkill("Node.js, PostgreSQL", "Postgres")).toBe(true);
    expect(hasSkill("built REST services", "REST APIs")).toBe(true);
  });

  it("looks past generic words the model adds to a skill", () => {
    expect(hasSkill("Git, GitHub Actions", "CI/CD pipelines")).toBe(true);
    expect(hasSkill("Docker, AWS", "Docker experience")).toBe(true);
    expect(hasSkill("Express", "Express framework")).toBe(true);
    // stripping must not loosen whole-word matching
    expect(hasSkill("JavaScript", "Java frameworks")).toBe(false);
  });

  it("counts a unit-test framework as unit testing, but not as integration testing", () => {
    expect(hasSkill("Vitest, Zod", "unit testing")).toBe(true);
    expect(hasSkill("Vitest, Zod", "integration testing")).toBe(false);
  });

  it("is case-insensitive and ignores blanks", () => {
    expect(hasSkill("TYPESCRIPT", "typescript")).toBe(true);
    expect(hasSkill("anything", "  ")).toBe(false);
  });
});

describe("compare", () => {
  it("splits have/missing, dedupes, and scores required skills", () => {
    const r = compare("TypeScript, React, PostgreSQL", {
      required: ["TypeScript", "typescript", "React", "Go", "Kafka"],
      nice_to_have: ["PostgreSQL", "Terraform"],
    });
    expect(r.required).toEqual({ have: ["TypeScript", "React"], missing: ["Go", "Kafka"] });
    expect(r.niceToHave).toEqual({ have: ["PostgreSQL"], missing: ["Terraform"] });
    expect(r.score).toBe(50);
  });

  it("has no score when the posting names no required skills", () => {
    expect(compare("React", { required: [], nice_to_have: ["Go"] }).score).toBeNull();
  });

  it("caps junk from the model", () => {
    const r = compare("x", { required: Array.from({ length: 80 }, (_, i) => `Skill ${i}`), nice_to_have: ["a".repeat(500)] });
    expect(r.required.have.length + r.required.missing.length).toBe(25);
    expect(r.niceToHave.missing[0]).toHaveLength(60);
  });
});

describe("groqExtractor", () => {
  const ok = (content: string): typeof fetch =>
    (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })) as typeof fetch;

  it("returns the parsed skills and sends the key as a bearer token", async () => {
    let seen: { url: string; auth: string | null; body: Record<string, any> } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, auth: new Headers(init.headers).get("authorization"), body: JSON.parse(String(init.body)) };
      return ok('{"required":["Go"],"nice_to_have":[]}')(url, init);
    }) as unknown as typeof fetch;
    const out = await groqExtractor({ apiKey: "k-123", model: "m", fetchImpl })("some job description");
    expect(out.required).toEqual(["Go"]);
    expect(seen?.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(seen?.auth).toBe("Bearer k-123");
    expect(seen?.body.model).toBe("m");
    expect(seen?.body.response_format.type).toBe("json_schema");
    expect(seen?.body.response_format.json_schema.strict).toBe(true);
    expect(seen?.body.messages[1]).toEqual({ role: "user", content: "some job description" });
  });

  it("reports unavailable without a key, without calling out", async () => {
    let called = false;
    const fetchImpl = (async () => { called = true; return new Response("{}"); }) as unknown as typeof fetch;
    await expect(groqExtractor({ apiKey: "", model: "m", fetchImpl })("x")).rejects.toBeInstanceOf(ExtractorUnavailable);
    expect(called).toBe(false);
  });

  it.each([
    ["an HTTP error", (async () => new Response("rate limited", { status: 429 })) as unknown as typeof fetch],
    ["a network error", (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch],
    ["non-JSON content", ok("sorry, I can't help")],
    ["the wrong shape", ok('{"required":"Go"}')],
    ["an empty body", (async () => new Response("", { status: 200 })) as unknown as typeof fetch],
  ])("fails cleanly on %s, and the error never contains the key", async (_name, fetchImpl) => {
    const err = await groqExtractor({ apiKey: "secret-key", model: "m", fetchImpl })("x").catch((e) => e);
    expect(err).toBeInstanceOf(ExtractorFailed);
    expect(String(err.message)).not.toContain("secret-key");
  });
});

describe("config", () => {
  it("defaults to a Groq model that is still served", async () => {
    const { config } = await import("../src/config.js");
    // llama-3.3-70b-versatile was shut down by Groq on 2026-08-16.
    expect(config.groqModel).toBe(process.env.GROQ_MODEL ?? "openai/gpt-oss-120b");
  });
});

describe("/api/match", () => {
  const JD = "We need a backend engineer with TypeScript, Go and Kafka experience. Terraform is a plus.";
  const fake: Extractor = async () => ({ required: ["TypeScript", "Go", "Kafka"], nice_to_have: ["Terraform"] });
  let db: Db;

  async function build(extractor?: Extractor) {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    db = new Pool() as unknown as Db;
    await runMigrations(db);
    return createApp(db, extractor ? { extractor } : {});
  }
  async function signup(app: Awaited<ReturnType<typeof build>>, email = "abhi@example.com") {
    const res = await request(app).post("/api/auth/register").send({ name: "Abhi", email, password: "secret123" });
    return { Authorization: `Bearer ${res.body.token}` };
  }

  let app: Awaited<ReturnType<typeof build>>;
  beforeEach(async () => { app = await build(fake); });

  it("requires login", async () => {
    expect((await request(app).post("/api/match").send({ description: JD })).status).toBe(401);
    expect((await request(app).get("/api/match/profile")).status).toBe(401);
  });

  it("stores and returns the profile, privately per user", async () => {
    const a = await signup(app);
    const b = await signup(app, "other@example.com");
    expect((await request(app).get("/api/match/profile").set(a)).body.skills).toBe("");
    await request(app).put("/api/match/profile").set(a).send({ skills: "  TypeScript, React  " }).expect(200);
    expect((await request(app).get("/api/match/profile").set(a)).body.skills).toBe("TypeScript, React");
    expect((await request(app).get("/api/match/profile").set(b)).body.skills).toBe("");
  });

  it("asks for skills before matching", async () => {
    const a = await signup(app);
    const res = await request(app).post("/api/match").set(a).send({ description: JD });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/skills first/i);
  });

  it("compares a job description with the saved skills", async () => {
    const a = await signup(app);
    await request(app).put("/api/match/profile").set(a).send({ skills: "TypeScript, Node, Postgres" });
    const res = await request(app).post("/api/match").set(a).send({ description: JD });
    expect(res.status).toBe(200);
    expect(res.body.required).toEqual({ have: ["TypeScript"], missing: ["Go", "Kafka"] });
    expect(res.body.niceToHave).toEqual({ have: [], missing: ["Terraform"] });
    expect(res.body.score).toBe(33);
  });

  it("validates the description length", async () => {
    const a = await signup(app);
    await request(app).put("/api/match/profile").set(a).send({ skills: "x" });
    expect((await request(app).post("/api/match").set(a).send({ description: "too short" })).status).toBe(400);
    expect((await request(app).post("/api/match").set(a).send({ description: "x".repeat(8001) })).status).toBe(400);
  });

  it("degrades to a friendly 502 when the provider fails, and keeps working afterwards", async () => {
    let fail = true;
    const flaky: Extractor = async () => { if (fail) throw new ExtractorFailed("Groq responded 500"); return fake(""); };
    const flakyApp = await build(flaky);
    const a = await signup(flakyApp);
    await request(flakyApp).put("/api/match/profile").set(a).send({ skills: "TypeScript" });
    const bad = await request(flakyApp).post("/api/match").set(a).send({ description: JD });
    expect(bad.status).toBe(502);
    expect(bad.body.error).toMatch(/couldn't analyse/i);
    // the rest of the API is untouched
    expect((await request(flakyApp).get("/api/applications").set(a)).status).toBe(200);
    fail = false;
    expect((await request(flakyApp).post("/api/match").set(a).send({ description: JD })).status).toBe(200);
  });

  it("reports 503 when no key is configured, and the rest of the API still works", async () => {
    const noKey = await build(groqExtractor({ apiKey: "", model: "m" }));
    const a = await signup(noKey);
    await request(noKey).put("/api/match/profile").set(a).send({ skills: "TypeScript" });
    const res = await request(noKey).post("/api/match").set(a).send({ description: JD });
    expect(res.status).toBe(503);
    expect((await request(noKey).get("/api/applications").set(a)).status).toBe(200);
  });

  it("limits each user to 6 analyses a minute", async () => {
    const a = await signup(app);
    await request(app).put("/api/match/profile").set(a).send({ skills: "TypeScript" });
    for (let i = 0; i < 6; i++) expect((await request(app).post("/api/match").set(a).send({ description: JD })).status).toBe(200);
    expect((await request(app).post("/api/match").set(a).send({ description: JD })).status).toBe(429);
  });
});
