-- A5.11 Submission idempotency + session fencing (additive)
-- Baseline: 0001_learning_sessions.sql
-- Decisions: A5.6.1 + A5.8 + A5.9 (atomicity/idempotency gate)

-- 1) Session fencing/version (additive). No owner_token stored in learning_sessions.
ALTER TABLE learning_sessions ADD COLUMN state_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learning_sessions ADD COLUMN last_submission_id TEXT NULL;
ALTER TABLE learning_sessions ADD COLUMN last_activity_id TEXT NULL; -- optional observability; resolver remains authoritative
ALTER TABLE learning_sessions ADD COLUMN updated_at TEXT NULL;

-- 2) Submission idempotency + replay + Model A lease/ownership.
-- submission_id is GLOBALLY UNIQUE (PK). Prevents cross-session collision and simplifies replay lookup.
CREATE TABLE IF NOT EXISTS learning_message_submissions (
  submission_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  input_kind TEXT NOT NULL, -- state_changing|invalid_input|no_answer|unknown_eval
  status TEXT NOT NULL, -- claimed|processing|completed|failed_retryable|failed_terminal|expired_tombstone
  owner_token TEXT NULL, -- ownership/fencing secret stored ONLY here (never in learning_sessions)
  lease_expires_at TEXT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  expected_state_version INTEGER NOT NULL,
  response_snapshot_json TEXT NULL, -- canonical JSON snapshot returned on replay
  diagnostic_json TEXT NULL, -- sanitized minimal diagnostic; no raw child PII / no learning evidence
  result_code TEXT NULL, -- ok|invalid_input|no_answer|eval_unknown|conflict|lost_ownership|stale_state|in_progress
  error_code TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT NULL,
  FOREIGN KEY (session_id) REFERENCES learning_sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_lms_session_created ON learning_message_submissions(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lms_status_lease ON learning_message_submissions(status, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_lms_session_child ON learning_message_submissions(session_id, child_id);
CREATE INDEX IF NOT EXISTS idx_lms_request_hash ON learning_message_submissions(request_hash);

-- 3) Gate guard for trigger-based atomic abort (A5.11 Model A / D1 batch atomicity proof).
CREATE TABLE IF NOT EXISTS learning_submission_gate_guard (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ok INTEGER NOT NULL,
  label TEXT NOT NULL,
  submission_id TEXT NULL,
  created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS abort_learning_submission_gate
BEFORE INSERT ON learning_submission_gate_guard
WHEN NEW.ok = 0
BEGIN
  SELECT RAISE(ABORT, 'GATE_FAILED');
END;

CREATE INDEX IF NOT EXISTS idx_lsgg_created_at ON learning_submission_gate_guard(created_at);
