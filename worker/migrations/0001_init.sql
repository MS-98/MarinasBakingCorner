-- Nor Tari Cookie Awards: votes and private comments.
-- All three tables are private. The Worker's only read route (GET /api/results) returns
-- totals computed from `submissions` and `choices`; nothing ever reads `feedback` except
-- the owner's command-line export.

-- One row per guest submission. `id` is a random UUID created on the guest's device, so a
-- retried send can never be stored twice. `client_hash` is SHA-256(secret salt | IP | UTC date):
-- used only for the hourly rate limit, it changes every day and the raw IP is never stored.
CREATE TABLE submissions (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL,
  created_at  INTEGER NOT NULL, -- Unix time in seconds (UTC)
  lang        TEXT NOT NULL,
  client_hash TEXT NOT NULL
);

CREATE INDEX submissions_rate ON submissions (client_hash, created_at);
CREATE INDEX submissions_event ON submissions (event_id);

-- Public answers: one row per chosen sweet per question.
CREATE TABLE choices (
  submission_id TEXT NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  question_id   TEXT NOT NULL,
  sweet_id      TEXT NOT NULL,
  PRIMARY KEY (submission_id, question_id, sweet_id)
);

-- Private written feedback. sweet_id = 'general' holds the "Anything else?" answer.
CREATE TABLE feedback (
  submission_id TEXT NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  sweet_id      TEXT NOT NULL,
  body          TEXT NOT NULL,
  PRIMARY KEY (submission_id, sweet_id)
);
