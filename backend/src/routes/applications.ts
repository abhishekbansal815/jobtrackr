import { Router } from "express";
import { inTransaction, type Db } from "../db.js";
import { requireAuth } from "../auth.js";
import { HttpError } from "../http.js";
import { STATUSES, applicationInput, applicationPatch, isoDate } from "../schemas.js";
import { parseCsv, toCsv } from "../csv.js";

const COLUMNS = ["company", "role", "status", "source", "job_url", "location", "salary", "notes", "applied_on",
  "next_action", "next_action_on"] as const;
const SELECT = `SELECT id, company, role, status, source, job_url, location, salary, notes,
  applied_on, next_action, next_action_on, created_at, updated_at FROM applications`;

/** Columns in the CSV, in order. Chosen so an export re-imports cleanly. */
const CSV_COLUMNS = ["company", "role", "status", "source", "location", "salary",
  "job_url", "applied_on", "next_action", "next_action_on", "notes"] as const;

/** Enough for a real job search; small enough that one request stays quick. */
const IMPORT_MAX_ROWS = 500;

/** The pipeline, in order. Wishlist is not a stage, and rejected/ghosted are exits. */
const FUNNEL_STAGES = ["applied", "screening", "interview", "offer"] as const;

/** Statuses where chasing a reply no longer makes sense. */
const CLOSED_STATUSES = ["rejected", "ghosted"] as const;

/** A Date as "YYYY-MM-DD" in the running process's own timezone, not UTC. */
function localDateString(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** The Monday on or before a given day, as "YYYY-MM-DD". */
function weekStart(isoDay: string): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7;  // Sunday is 0, so shift to make Monday 0
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

/** Adds whole days to a "YYYY-MM-DD" string and returns the same format. */
function addDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const PAGE_DEFAULT = 20;
const PAGE_MAX = 100;
const QUERY_MAX = 100;

/** Reads a positive integer query parameter, rejecting anything that isn't one. */
function intQuery(raw: unknown, name: string, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== "string") throw new HttpError(400, `${name} must be a single number`);
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${name} must be a whole number between ${min} and ${max}`);
  }
  return n;
}

/**
 * Search uses STRPOS rather than LIKE on purpose: LIKE would treat % and _ in
 * the user's search term as wildcards, so searching for "100%" would match
 * everything. STRPOS compares literal text, so no escaping is needed.
 */
function searchClause(index: number): string {
  return `(STRPOS(LOWER(company), $${index}) > 0 OR STRPOS(LOWER(role), $${index}) > 0)`;
}

interface HistoryRow { id: number; from_status: string | null; to_status: string; changed_at: Date | string }

/** Timestamps go out as ISO strings whatever the driver hands back. */
function historyDto(row: HistoryRow) {
  const at = row.changed_at;
  return {
    id: row.id,
    from_status: row.from_status,
    to_status: row.to_status,
    changed_at: at instanceof Date ? at.toISOString() : new Date(at).toISOString(),
  };
}

/**
 * Appends one entry to an application's timeline. Written as a separate
 * statement rather than inside a transaction with the application write; if it
 * ever fails the application still saves, which is the safer way round.
 */
async function recordStatus(db: Db, applicationId: number, from: string | null, to: string): Promise<void> {
  // Stamp the time now rather than relying on the column default: inside a
  // transaction Postgres's now() is when the transaction *began*, so an edit
  // that waited on the row lock would be dated before the edit it waited for,
  // and the timeline would show the changes out of order.
  await db.query(
    "INSERT INTO status_history (application_id, from_status, to_status, changed_at) VALUES ($1, $2, $3, $4)",
    [applicationId, from, to, new Date()],
  );
}

/** DATE columns come back as JS Dates from some drivers; the API always returns "YYYY-MM-DD". */
function toDto(row: Record<string, unknown>) {
  for (const key of ["applied_on", "next_action_on"]) {
    const d = row[key];
    if (d instanceof Date) {
      const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
      row[key] = local.toISOString().slice(0, 10);
    }
  }
  return row;
}

export function applicationsRouter(db: Db): Router {
  const r = Router();
  r.use(requireAuth(db));

  r.get("/", async (req, res) => {
    const status = typeof req.query.status === "string" && req.query.status ? req.query.status : undefined;
    if (status && !(STATUSES as readonly string[]).includes(status)) throw new HttpError(400, "Unknown status");

    const term = (typeof req.query.q === "string" ? req.query.q : "").trim().slice(0, QUERY_MAX);
    const page = intQuery(req.query.page, "page", 1, 1, 100_000);
    const limit = intQuery(req.query.limit, "limit", PAGE_DEFAULT, 1, PAGE_MAX);

    const where = ["user_id = $1"];
    const params: unknown[] = [req.user!.id];
    if (status) {
      params.push(status);
      where.push(`status = $${params.length}`);
    }
    if (term) {
      params.push(term.toLowerCase());
      where.push(searchClause(params.length));
    }
    const filter = ` WHERE ${where.join(" AND ")}`;

    const counted = await db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM applications${filter}`, params);
    const total = Number(counted.rows[0].count);
    const pages = Math.max(1, Math.ceil(total / limit));

    const { rows } = await db.query(
      `${SELECT}${filter} ORDER BY COALESCE(applied_on, created_at::date) DESC, id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    res.json({ items: rows.map(toDto), total, page, limit, pages });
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

  /**
   * Numbers for the two charts: how many applications went out each week, and
   * how far they got. The funnel counts applications that ever *reached* a
   * stage, read from the status history, rather than where they sit now —
   * otherwise an offer that was later declined would vanish from "interview".
   */
  r.get("/analytics", async (req, res) => {
    const weeks = intQuery(req.query.weeks, "weeks", 12, 1, 52);
    const today = req.query.today === undefined
      ? localDateString(new Date())
      : isoDate.parse(req.query.today);

    const dated = await db.query<{ applied_on: Date | string | null }>(
      "SELECT applied_on FROM applications WHERE user_id = $1 AND applied_on IS NOT NULL",
      [req.user!.id],
    );
    const counts = new Map<string, number>();
    for (const row of dated.rows) {
      const day = row.applied_on instanceof Date
        ? localDateString(row.applied_on)
        : String(row.applied_on).slice(0, 10);
      const start = weekStart(day);
      counts.set(start, (counts.get(start) ?? 0) + 1);
    }
    // Always emit a continuous run of weeks, so a quiet week shows as a gap
    // rather than being silently dropped and distorting the shape.
    const perWeek: Array<{ weekStart: string; count: number }> = [];
    let cursor = weekStart(today);
    for (let i = 0; i < weeks; i++) {
      perWeek.unshift({ weekStart: cursor, count: counts.get(cursor) ?? 0 });
      cursor = addDays(cursor, -7);
    }

    const reached = await db.query<{ application_id: number; to_status: string }>(
      `SELECT DISTINCT h.application_id, h.to_status
         FROM status_history h JOIN applications a ON a.id = h.application_id
        WHERE a.user_id = $1`,
      [req.user!.id],
    );
    const everReached = new Map<string, Set<number>>();
    for (const row of reached.rows) {
      if (!everReached.has(row.to_status)) everReached.set(row.to_status, new Set());
      everReached.get(row.to_status)!.add(row.application_id);
    }
    // Reaching a stage implies every stage before it, even when the record
    // does not say so — an application entered straight at "interview" was
    // plainly applied for. Counting only exact matches undercounts the top of
    // the funnel and lets a later stage look better than the one before it.
    const funnel = FUNNEL_STAGES.map((status, i) => {
      const atOrBeyond = new Set<number>();
      for (const later of FUNNEL_STAGES.slice(i)) {
        for (const id of everReached.get(later) ?? []) atOrBeyond.add(id);
      }
      return { status, reached: atOrBeyond.size };
    });

    res.json({ perWeek, funnel });
  });

  r.get("/export.csv", async (req, res) => {
    const { rows } = await db.query(
      `${SELECT} WHERE user_id = $1 ORDER BY COALESCE(applied_on, created_at::date) DESC, id DESC`,
      [req.user!.id],
    );
    const items = rows.map(toDto) as Array<Record<string, unknown>>;
    const body = toCsv([
      [...CSV_COLUMNS],
      ...items.map((a) => CSV_COLUMNS.map((c) => a[c] as string | null)),
    ]);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition",
      `attachment; filename="jobtrackr-${localDateString(new Date())}.csv"`);
    res.send(body);
  });

  /**
   * Imports a CSV. Rows are independent: a bad row is reported and skipped
   * rather than failing the whole file, because a 200-row export with one
   * mistyped date should not be all-or-nothing.
   */
  r.post("/import", async (req, res) => {
    const text = (req.body as { csv?: unknown } | undefined)?.csv;
    if (typeof text !== "string" || !text.trim()) {
      throw new HttpError(400, "Expected a 'csv' field containing the file contents");
    }

    let rows: string[][];
    try {
      rows = parseCsv(text);
    } catch {
      throw new HttpError(400, "That file could not be read as CSV (a quoted field is never closed)");
    }
    if (rows.length < 2) throw new HttpError(400, "The file needs a header row and at least one row of data");

    const header = rows[0].map((h) => h.trim().toLowerCase());
    for (const required of ["company", "role"]) {
      if (!header.includes(required)) throw new HttpError(400, `The header row is missing a "${required}" column`);
    }
    const body = rows.slice(1);
    if (body.length > IMPORT_MAX_ROWS) {
      throw new HttpError(400, `That file has ${body.length} rows; the limit is ${IMPORT_MAX_ROWS} at a time`);
    }

    const errors: Array<{ row: number; field: string; message: string }> = [];
    let imported = 0;

    for (const [i, cells] of body.entries()) {
      const line = i + 2; // 1-based, and the header is line 1
      const record = Object.fromEntries(header.map((h, c) => [h, (cells[c] ?? "").trim()]));
      const parsed = applicationInput.safeParse(record);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errors.push({ row: line, field: String(issue.path[0] ?? ""), message: issue.message });
        }
        continue;
      }
      const a = parsed.data;
      // Each row is its own transaction: rows stay independent of each other,
      // but a row never lands without its first history entry.
      await inTransaction(db, async (tx) => {
        const { rows: made } = await tx.query<{ id: number }>(
          `INSERT INTO applications (user_id, ${COLUMNS.join(", ")})
           VALUES ($1, ${COLUMNS.map((_, n) => `$${n + 2}`).join(", ")}) RETURNING id, status`,
          [req.user!.id, ...COLUMNS.map((c) => a[c])],
        );
        await recordStatus(tx, made[0].id, null, a.status);
      });
      imported++;
    }

    res.json({ imported, skipped: body.length - imported, errors });
  });

  /**
   * What needs chasing. "Overdue" depends on which day it is where the user
   * is, not where the server runs, so the client passes its own date; the
   * server's date is only a fallback.
   */
  r.get("/follow-ups", async (req, res) => {
    const today = req.query.today === undefined
      ? localDateString(new Date())
      : isoDate.parse(req.query.today);
    const horizon = addDays(today, 7);

    const { rows } = await db.query(
      `${SELECT} WHERE user_id = $1
         AND next_action_on IS NOT NULL
         AND next_action_on <= $2
         AND status <> $3 AND status <> $4
       ORDER BY next_action_on ASC, id ASC`,
      [req.user!.id, horizon, ...CLOSED_STATUSES],
    );
    const items = rows.map(toDto) as Array<Record<string, unknown>>;
    res.json({
      today,
      overdue: items.filter((a) => String(a.next_action_on) < today),
      dueSoon: items.filter((a) => String(a.next_action_on) >= today),
    });
  });

  r.get("/:id", async (req, res) => {
    const { rows } = await db.query(`${SELECT} WHERE id = $1 AND user_id = $2`, [Number(req.params.id), req.user!.id]);
    if (!rows[0]) throw new HttpError(404, "Application not found");
    res.json(toDto(rows[0]));
  });

  r.post("/", async (req, res) => {
    const a = applicationInput.parse(req.body);
    const created = await inTransaction(db, async (tx) => {
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO applications (user_id, ${COLUMNS.join(", ")})
         VALUES ($1, ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}) RETURNING id`,
        [req.user!.id, ...COLUMNS.map((c) => a[c])],
      );
      const row = (await tx.query(`${SELECT} WHERE id = $1`, [rows[0].id])).rows[0];
      await recordStatus(tx, rows[0].id, null, row.status);
      return row;
    });
    res.status(201).json(toDto(created));
  });

  r.get("/:id/history", async (req, res) => {
    const id = Number(req.params.id);
    const owned = await db.query("SELECT 1 FROM applications WHERE id = $1 AND user_id = $2", [id, req.user!.id]);
    if (!owned.rowCount) throw new HttpError(404, "Application not found");
    const { rows } = await db.query<HistoryRow>(
      `SELECT id, from_status, to_status, changed_at FROM status_history
       WHERE application_id = $1 ORDER BY changed_at ASC, id ASC`,
      [id],
    );
    res.json({ items: rows.map(historyDto) });
  });

  r.patch("/:id", async (req, res) => {
    const patch = applicationPatch.parse(req.body);
    const keys = COLUMNS.filter((c) => c in patch && (req.body as Record<string, unknown>)[c] !== undefined);
    if (!keys.length) throw new HttpError(400, "Nothing to update");
    const id = Number(req.params.id);

    const after = await inTransaction(db, async (tx) => {
      // Read the status first: once the UPDATE lands, what it used to be is gone.
      // FOR UPDATE locks the row, so two edits at once can't both read the same
      // "before" and record a status change that never happened.
      const before = await tx.query<{ status: string }>(
        "SELECT status FROM applications WHERE id = $1 AND user_id = $2 FOR UPDATE", [id, req.user!.id]);
      if (!before.rowCount) throw new HttpError(404, "Application not found");

      const sets = keys.map((k, i) => `${k} = $${i + 3}`).join(", ");
      await tx.query(
        `UPDATE applications SET ${sets}, updated_at = now() WHERE id = $1 AND user_id = $2`,
        [id, req.user!.id, ...keys.map((k) => patch[k])],
      );

      const row = (await tx.query(`${SELECT} WHERE id = $1`, [id])).rows[0];
      if (row.status !== before.rows[0].status) {
        await recordStatus(tx, id, before.rows[0].status, row.status);
      }
      return row;
    });
    res.json(toDto(after));
  });

  r.delete("/:id", async (req, res) => {
    const { rowCount } = await db.query("DELETE FROM applications WHERE id = $1 AND user_id = $2",
      [Number(req.params.id), req.user!.id]);
    if (!rowCount) throw new HttpError(404, "Application not found");
    res.status(204).end();
  });

  return r;
}
