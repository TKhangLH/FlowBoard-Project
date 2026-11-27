-- Record comment events that update an existing notification.
CREATE TABLE IF NOT EXISTS notification_coalesced_events (
  dedupe_key text PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notification_coalesced_events_notification
  ON notification_coalesced_events (notification_id);

ALTER TABLE notification_coalesced_events ENABLE ROW LEVEL SECURITY;

-- Existing groups retain only the first event key and the most recent comment ID.
INSERT INTO notification_coalesced_events (dedupe_key, notification_id)
SELECT 'inapp:comment-event:' || comment_id || ':' || user_id, id
FROM notifications
WHERE type = 'card_comment' AND group_count > 1 AND comment_id IS NOT NULL
ON CONFLICT (dedupe_key) DO NOTHING;
