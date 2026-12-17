-- 17 Dec (Ritwick's answers to BRD open items A3 and A6).

-- A3: staffing agencies are no longer reviewed by hand. Any agency waiting for review is verified now
-- (its domain was already proven by a work-email code).
UPDATE companies SET verification_status = 'verified', verified_at = coalesce(verified_at, now())
WHERE verification_status = 'under_review';

-- A3: a job an agency posts on behalf of a client can tag the client's company page.
ALTER TABLE jobs ADD COLUMN client_company_id uuid REFERENCES companies(id) ON DELETE SET NULL;
CREATE INDEX ON jobs (client_company_id) WHERE client_company_id IS NOT NULL;
