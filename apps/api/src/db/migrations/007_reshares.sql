-- 17 Dec (Ritwick): people can reshare someone else's post to their profile and feed. A reshare is a post of its own
-- (type 'reshare') pointing at the original, with an optional note. It counts toward the person's 2 posts a day.
ALTER TABLE posts ADD COLUMN reshare_of uuid REFERENCES posts(id) ON DELETE CASCADE;
ALTER TABLE posts DROP CONSTRAINT posts_type_check;
ALTER TABLE posts ADD CONSTRAINT posts_type_check CHECK (type IN ('diary','achievement','blog','team_photo','reshare'));
ALTER TABLE posts ADD CONSTRAINT posts_reshare_check CHECK ((type = 'reshare') = (reshare_of IS NOT NULL));
ALTER TABLE posts ADD CONSTRAINT posts_reshare_body_check CHECK (type <> 'reshare' OR (char_length(body) <= 500 AND topic_id IS NULL));
-- One live reshare of a post per person (deleting it frees the slot, but the deleted one still counts toward the day).
CREATE UNIQUE INDEX posts_one_reshare_idx ON posts (author_user_id, reshare_of) WHERE type = 'reshare' AND status = 'published';
CREATE INDEX posts_reshare_of_idx ON posts (reshare_of) WHERE reshare_of IS NOT NULL;
