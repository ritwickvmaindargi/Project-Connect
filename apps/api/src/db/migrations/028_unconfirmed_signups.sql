-- 29 Dec 2026 (DECISIONS SF2): before this, Google or LinkedIn sign-in took over an account whose email was never
-- confirmed and left the first person's password and sessions working. Such accounts are the ones with a linked sign-in and
-- a password where no email link was opened at the moment the email became verified. A password set through a reset link
-- proves the mailbox, so those are left alone. The owner keeps Google or LinkedIn, or sets a new password by email.
WITH affected AS (
  UPDATE users u SET password_hash = NULL
  WHERE u.password_hash IS NOT NULL AND (u.google_sub IS NOT NULL OR u.linkedin_sub IS NOT NULL) AND u.email_verified_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM one_time_codes c WHERE c.user_id = u.id AND c.purpose = 'verify_email'
      AND c.used_at BETWEEN u.email_verified_at - interval '1 minute' AND u.email_verified_at + interval '1 minute')
    AND NOT EXISTS (SELECT 1 FROM one_time_codes c WHERE c.user_id = u.id AND c.purpose = 'reset_password'
      AND c.used_at >= u.email_verified_at - interval '1 minute')
  RETURNING u.id
), logged AS (
  INSERT INTO audit_log (actor_id, action, target_type, target_id)
  SELECT NULL, 'account.unconfirmed_password_removed', 'user', id::text FROM affected
)
UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM affected);
