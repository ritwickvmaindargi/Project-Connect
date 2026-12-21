-- Celebratory notifications (17 Dec 2026): good-news milestones carry payload.celebrate and get a one-time pop-up.
ALTER TABLE notifications ADD COLUMN celebration_shown_at timestamptz;
CREATE INDEX notifications_celebration_pending ON notifications (user_id, created_at)
  WHERE celebration_shown_at IS NULL AND read_at IS NULL AND payload ? 'celebrate';
