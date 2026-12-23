-- Job alerts by email (23 Dec 2026, Ritwick): one email a day listing new jobs that match a member's role and city.
-- Whether someone wants them is an ordinary notification preference (type job_alerts); this table only tracks sending.
CREATE TABLE job_alerts (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  unsubscribe_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), -- in every alert email, works without signing in
  last_checked_at timestamptz, -- at most one check, so at most one email, per day
  covered_until timestamptz,   -- jobs published up to here were already sent
  last_email_at timestamptz    -- counts toward the daily total
);
CREATE INDEX ON job_alerts (last_email_at);
