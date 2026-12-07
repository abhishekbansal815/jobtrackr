import { config } from "./config.js";
import { createPool } from "./db.js";
import { runMigrations } from "./migrate.js";
import { createApp } from "./app.js";

const pool = createPool();
const applied = await runMigrations(pool); // safe to run on every start: each migration runs once
if (applied.length) console.log(`Migrations applied: ${applied.join(", ")}`);

const server = createApp(pool).listen(config.port, () => console.log(`JobTrackr API listening on :${config.port}`));

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => server.close(() => pool.end().then(() => process.exit(0))));
}
