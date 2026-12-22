-- 22 Dec (Ritwick): "Continue with Google" next to "Continue with LinkedIn"; the CV upload is dropped.
-- A Google sign-in for a new email waits here, like LinkedIn's, while the person finishes sign-up.
ALTER TABLE pending_social_signups DROP CONSTRAINT pending_social_signups_provider_check;
ALTER TABLE pending_social_signups ADD CONSTRAINT pending_social_signups_provider_check CHECK (provider IN ('linkedin','google'));
