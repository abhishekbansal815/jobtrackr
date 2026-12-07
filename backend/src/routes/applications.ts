import { Router } from "express";
import type { Db } from "../db.js";
import { requireAuth } from "../auth.js";
import { HttpError } from "../http.js";
import { STATUSES, applicationInput, applicationPatch } from "../schemas.js";

const COLUMNS = ["company", "role", "status", "source", "job_url", "location", "salary", "notes", "applied_on"] as const;
const SELECT = `SELECT id, company, role, status, source, job_url, location, salary, notes,
  applied_on, created_at, updated_at FROM applications`;

/** DATE columns come back as JS Dates from some drivers; the API always returns "YYYY-MM-DD". */
function toDto(row: Record<string, unknown>) {
  const d = row.applied_on;
  if (d instanceof Date) {
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
    row.applied_on = local.toISOString().slice(0, 10);
  }
  return row;
}

export function applicationsRouter(db: Db): Router {
  const r = Router();
  r.use(requireAuth);

  r.get("/", async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    if (status && !(STATUSES as readonly string[]).includes(status)) throw new HttpError(400, "Unknown status");
    const params: unknown[] = [req.user!.id];
    let sql = `${SELECT} WHERE user_id = $1`;
    if (status) { params.push(status); sql += " AND status = $2"; }
    sql += " ORDER BY COALESCE(applied_on, created_at::date) DESC, id DESC";
    res.json({ items: (await db.query(sql, params)).rows.map(toDto) });
  });

  r.get("/stats", async (req, res) => {
    const { rows } = await db.query<{ status: string; count: string }>(
      "SELECT status, COUNT(*) AS count FROM applications WHERE user_id = $1 GROUP BY status", [req.user!.id]);
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<string, number>;
    for (const row of rows) byStatus[row.status] = Number(row.count);
    const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const responded = byStatus.screening + byStatus.interview + byStatus.offer + byStatus.rejected;
    const sent = total - byStatus.wishlist;
    res.json({ total, byStatus, responseRate: sent ? Math.round((responded / sent) * 100) : 0 });
  });

  r.get("/:id", async (req, res) => {
    const { rows } = await db.query(`${SELECT} WHERE id = $1 AND user_id = $2`, [Number(req.params.id), req.user!.id]);
    if (!rows[0]) throw new HttpError(404, "Application not found");
    res.json(toDto(rows[0]));
  });

  r.post("/", async (req, res) => {
    const a = applicationInput.parse(req.body);
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO applications (user_id, ${COLUMNS.join(", ")})
       VALUES ($1, ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id`,
      [req.user!.id, ...COLUMNS.map((c) => a[c])],
    );
    const created = await db.query(`${SELECT} WHERE id = $1`, [rows[0].id]);
    res.status(201).json(toDto(created.rows[0]));
  });

  r.patch("/:id", async (req, res) => {
    const patch = applicationPatch.parse(req.body);
    const keys = COLUMNS.filter((c) => c in patch && (req.body as Record<string, unknown>)[c] !== undefined);
    if (!keys.length) throw new HttpError(400, "Nothing to update");
    const sets = keys.map((k, i) => `${k} = $${i + 3}`).join(", ");
    const { rowCount } = await db.query(
      `UPDATE applications SET ${sets}, updated_at = now() WHERE id = $1 AND user_id = $2`,
      [Number(req.params.id), req.user!.id, ...keys.map((k) => patch[k])],
    );
    if (!rowCount) throw new HttpError(404, "Application not found");
    res.json(toDto((await db.query(`${SELECT} WHERE id = $1`, [Number(req.params.id)])).rows[0]));
  });

  r.delete("/:id", async (req, res) => {
    const { rowCount } = await db.query("DELETE FROM applications WHERE id = $1 AND user_id = $2",
      [Number(req.params.id), req.user!.id]);
    if (!rowCount) throw new HttpError(404, "Application not found");
    res.status(204).end();
  });

  return r;
}
