-- Additive upgrade: durable retry queue for deleting superseded/removed user avatars from external storage.
CREATE TABLE IF NOT EXISTS avatar_cleanup_jobs (
  avatar_url text PRIMARY KEY,
  delete_after timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS avatar_cleanup_jobs_pending_idx
  ON avatar_cleanup_jobs (delete_after, avatar_url)
  WHERE deleted_at IS NULL;

-- Only the server-side database owner/BYPASSRLS role accesses this table.
ALTER TABLE avatar_cleanup_jobs ENABLE ROW LEVEL SECURITY;
