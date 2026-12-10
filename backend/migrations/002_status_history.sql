-- Every status change an application goes through, so the dashboard can show
-- how long something sat in "screening" before it moved.

CREATE TABLE IF NOT EXISTS status_history (
  id             SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  from_status    TEXT,
  to_status      TEXT NOT NULL,
  changed_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS status_history_application_idx
  ON status_history (application_id, changed_at);

-- Applications that already existed get one entry for the status they are in,
-- dated from when they were created, so no row has an empty timeline. The
-- migration runner applies each file once, so this needs no guard of its own.
INSERT INTO status_history (application_id, from_status, to_status, changed_at)
SELECT a.id, NULL, a.status, a.created_at FROM applications a;
