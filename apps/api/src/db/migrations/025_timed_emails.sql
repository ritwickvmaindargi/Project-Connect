-- Emails from the timed tasks (expiry warnings, reminders, auto-closed jobs) wait here and go out slowly, so one busy
-- day cannot use up the mail plan's daily limit (DECISIONS TT3). Rows are removed after a week, sent or not.
CREATE TABLE timed_emails (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,              -- set when a run claims the row, cleared again if sending fails
  attempts int NOT NULL DEFAULT 0
);
CREATE INDEX ON timed_emails (sent_at);
