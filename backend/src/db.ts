import pg from "pg";
import { config } from "./config.js";

// Return DATE columns as plain "YYYY-MM-DD" strings instead of JS Dates (avoids timezone shifts).
pg.types.setTypeParser(1082, (v: string) => v);

/** The slice of pg.Pool the app uses, so tests can pass an in-memory Postgres (pg-mem). */
export interface Db {
  query<R extends pg.QueryResultRow = any>(text: string, params?: unknown[]): Promise<pg.QueryResult<R>>;
  /** Present on a pool; a transaction needs one connection for all its statements. */
  connect?(): Promise<{ query: Db["query"]; release(): void }>;
}

/**
 * Runs `work` inside one transaction: every statement lands, or none does.
 * Statements must go through the `tx` handle it is given, not the pool, or
 * they would run on another connection outside the transaction.
 */
export async function inTransaction<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  if (!db.connect) return work(db); // already a single connection
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => { /* the original error matters more */ });
    throw err;
  } finally {
    client.release();
  }
}

export function createPool(): pg.Pool {
  return new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: config.dbSsl ? { rejectUnauthorized: false } : undefined,
    max: 5,
  });
}
