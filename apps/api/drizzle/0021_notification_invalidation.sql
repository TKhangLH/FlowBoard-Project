-- Keep read history and soft-revoke unread notifications whose cause is gone.
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS invalidation_reason text,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0;

ALTER TABLE notification_coalesced_events
  ADD COLUMN IF NOT EXISTS comment_id uuid REFERENCES card_comments(id) ON DELETE SET NULL;

-- Event keys are retained after deletion to prevent replay. The nullable FK tracks surviving members.
UPDATE notification_coalesced_events e
SET comment_id = c.id
FROM card_comments c
WHERE e.comment_id IS NULL AND c.id::text = split_part(e.dedupe_key, ':', 3);

INSERT INTO notification_coalesced_events (dedupe_key, notification_id, comment_id)
SELECT n.dedupe_key, n.id, c.id
FROM notifications n JOIN card_comments c ON c.id::text = split_part(n.dedupe_key, ':', 3)
WHERE n.type = 'card_comment' AND n.dedupe_key LIKE 'inapp:comment-event:%'
ON CONFLICT (dedupe_key) DO NOTHING;

INSERT INTO notification_coalesced_events (dedupe_key, notification_id, comment_id)
SELECT 'inapp:comment-event:' || comment_id || ':' || user_id, id, comment_id
FROM notifications
WHERE type = 'card_comment' AND comment_id IS NOT NULL
ON CONFLICT (dedupe_key) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_notification_coalesced_events_comment
  ON notification_coalesced_events (comment_id) WHERE comment_id IS NOT NULL;
