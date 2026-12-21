-- Ritwick, 21 Dec 2026: sign-up stays at 16, but applying for jobs needs 18. People confirm "I am 18 or over" once,
-- the first time they apply, go to an employer's site, turn on Open to work or accept an interview invitation.
ALTER TABLE users ADD COLUMN adult_confirmed_at timestamptz;
-- People who signed up before 17 Dec ticked "I am 18 or over" at sign-up (consent kind age18).
UPDATE users u SET adult_confirmed_at = c.at
  FROM (SELECT user_id, min(at) AS at FROM consents WHERE kind = 'age18' GROUP BY user_id) c
 WHERE c.user_id = u.id AND u.adult_confirmed_at IS NULL;
