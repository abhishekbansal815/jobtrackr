import { Router } from "express";
import type { Db } from "../db.js";
import { checkPassword, hashPassword, requireAuth, signToken } from "../auth.js";
import { HttpError } from "../http.js";
import { loginSchema, registerSchema } from "../schemas.js";
import { DEMO_EMAIL, ensureFreshDemo } from "../demo.js";

export function authRouter(db: Db): Router {
  const r = Router();

  r.post("/register", async (req, res) => {
    const body = registerSchema.parse(req.body);
    const exists = await db.query("SELECT 1 FROM users WHERE email = $1", [body.email]);
    if (exists.rowCount) throw new HttpError(409, "An account with this email already exists");
    const { rows } = await db.query<{ id: number; email: string; name: string }>(
      "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name",
      [body.email, body.name, await hashPassword(body.password)],
    );
    res.status(201).json({ token: signToken(rows[0]), user: rows[0] });
  });

  // "Try the demo": one click, no password. Rebuilds the demo data if it is stale.
  r.post("/demo", async (_req, res) => {
    const { user } = await ensureFreshDemo(db);
    res.json({ token: signToken(user), user });
  });

  r.post("/login", async (req, res) => {
    const body = loginSchema.parse(req.body);
    // Logging in with the demo login from the README gets the same fresh data as the button.
    if (body.email === DEMO_EMAIL) await ensureFreshDemo(db);
    const { rows } = await db.query<{ id: number; email: string; name: string; password_hash: string }>(
      "SELECT id, email, name, password_hash FROM users WHERE email = $1", [body.email]);
    const u = rows[0];
    // Same message for unknown email and wrong password, so the API doesn't reveal which emails exist.
    if (!u || !(await checkPassword(body.password, u.password_hash))) throw new HttpError(401, "Wrong email or password");
    const user = { id: u.id, email: u.email, name: u.name };
    res.json({ token: signToken(user), user });
  });

  // The app calls this on every page load, so it is also where a visitor who
  // stayed logged in to the demo gets the daily rebuild (login isn't needed).
  r.get("/me", requireAuth(db), async (req, res) => {
    if (req.user!.email === DEMO_EMAIL) await ensureFreshDemo(db);
    res.json({ user: req.user });
  });
  return r;
}
