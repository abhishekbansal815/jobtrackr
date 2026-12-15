-- Small key/value store for app-wide bookkeeping, e.g. when the demo account was last rebuilt.
CREATE TABLE app_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_state (key, value) VALUES ('demo_seeded_at', '1970-01-01T00:00:00.000Z');
