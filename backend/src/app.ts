import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import type { Db } from "./db.js";
import { errorHandler } from "./http.js";
import { applicationsRouter } from "./routes/applications.js";
import { authRouter } from "./routes/auth.js";
import { matchRouter } from "./routes/match.js";
import { groqExtractor, type Extractor } from "./matcher.js";

export interface AppOptions {
  /** Swappable so tests can fake the model; defaults to Groq, configured from the environment. */
  extractor?: Extractor;
}

export function createApp(db: Db, opts: AppOptions = {}) {
  const app = express();
  app.set("trust proxy", 1); // Render/Vercel sit behind a proxy; needed for correct client IPs in rate limiting
  app.use(helmet());
  // Browsers hide every response header from JS except a short safe list, so
  // the CSV download's filename would be invisible without naming it here.
  app.use(cors({ origin: config.corsOrigins, exposedHeaders: ["Content-Disposition"] }));
  app.use(express.json({ limit: "2mb" })); // CSV imports arrive as a JSON string

  app.get("/health", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      res.json({ ok: true, db: "up" });
    } catch {
      res.status(503).json({ ok: false, db: "down" });
    }
  });

  // Slow down password guessing: 20 auth attempts per 15 minutes per IP.
  app.use("/api/auth", rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false }));
  app.use("/api/auth", authRouter(db));
  app.use("/api/applications", applicationsRouter(db));
  app.use("/api/match", matchRouter(db, opts.extractor ?? groqExtractor({ apiKey: config.groqApiKey, model: config.groqModel, baseUrl: config.groqBaseUrl })));

  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
