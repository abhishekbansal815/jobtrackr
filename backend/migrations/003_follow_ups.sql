-- A reminder of the next thing to do on an application: send a thank-you note,
-- chase a recruiter, prepare for a round. Both columns are optional.

ALTER TABLE applications ADD COLUMN IF NOT EXISTS next_action    TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS next_action_on DATE;

-- The follow-ups panel asks "what is due, oldest first", so index the date.
CREATE INDEX IF NOT EXISTS applications_next_action_idx
  ON applications (user_id, next_action_on);
