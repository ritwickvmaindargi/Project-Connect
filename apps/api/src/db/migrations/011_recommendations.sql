-- Recommendations between colleagues (17 Dec 2026, Ritwick).
-- Only people who share verified work history (verified entries at the same company with overlapping dates)
-- can ask for or write one. The person who receives a recommendation chooses up to 4 to highlight on their profile.
CREATE TABLE recommendation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recommender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id),
  message text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','written','declined','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (requester_id <> recommender_id)
);
-- One open request per pair at a time.
CREATE UNIQUE INDEX recommendation_requests_open ON recommendation_requests (requester_id, recommender_id) WHERE status = 'pending';
CREATE INDEX ON recommendation_requests (recommender_id, status);

CREATE TABLE recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies(id),
  relationship text NOT NULL CHECK (relationship IN ('managed','reported_to','same_team','different_team','client_or_partner')),
  body text NOT NULL,
  highlighted boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  request_id uuid REFERENCES recommendation_requests(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  highlighted_at timestamptz,
  UNIQUE (author_id, recipient_id),
  CHECK (author_id <> recipient_id),
  CHECK (NOT (highlighted AND hidden))
);
CREATE INDEX ON recommendations (recipient_id) WHERE NOT hidden;
