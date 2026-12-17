import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Db } from "../db.js";
import { requireAuth } from "../auth.js";
import { HttpError } from "../http.js";
import { compare, ExtractorFailed, ExtractorUnavailable, type Extractor } from "../matcher.js";

const profileInput = z.object({ skills: z.string().trim().max(4000, "Skills are too long (4000 characters max)") });
const matchInput = z.object({
  description: z.string().trim().min(40, "Paste the full job description (at least 40 characters)")
    .max(8000, "That is too long (8000 characters max); paste just the requirements section"),
});

export function matchRouter(db: Db, extract: Extractor): Router {
  const r = Router();
  r.use(requireAuth(db));

  r.get("/profile", async (req, res) => {
    const { rows } = await db.query<{ skills: string | null }>("SELECT skills FROM users WHERE id = $1", [req.user!.id]);
    res.json({ skills: rows[0]?.skills ?? "" });
  });

  r.put("/profile", async (req, res) => {
    const { skills } = profileInput.parse(req.body);
    await db.query("UPDATE users SET skills = $1 WHERE id = $2", [skills, req.user!.id]);
    res.json({ skills });
  });

  // Each call spends the shared free-tier quota, so keep it modest per user.
  const limiter = rateLimit({
    windowMs: 60_000, limit: 6, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (req) => `u${req.user?.id ?? "anon"}`,
    message: { error: "Slow down a little: try again in a minute." },
  });

  r.post("/", limiter, async (req, res) => {
    const { description } = matchInput.parse(req.body);
    const { rows } = await db.query<{ skills: string | null }>("SELECT skills FROM users WHERE id = $1", [req.user!.id]);
    const profile = rows[0]?.skills ?? "";
    if (!profile.trim()) throw new HttpError(400, "Add your skills first, then paste a job description");
    try {
      res.json(compare(profile, await extract(description)));
    } catch (e) {
      if (e instanceof ExtractorUnavailable) throw new HttpError(503, "The job-description matcher is not set up on this server");
      if (e instanceof ExtractorFailed) {
        console.warn(`[match] ${e.message}`);
        throw new HttpError(502, "Couldn't analyse that right now. Try again in a minute.");
      }
      throw e;
    }
  });

  return r;
}
