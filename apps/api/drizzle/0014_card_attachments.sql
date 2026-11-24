-- PBI-046 additive upgrade. Apply in a transaction to the reviewed existing application schema.
-- Cleanup survives metadata rollback, soft delete and physical Card/List/Board cascade.
CREATE TABLE attachment_objects (
  storage_key text PRIMARY KEY,
  delete_after timestamptz,
  storage_deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachment_objects_cleanup_idx ON attachment_objects(delete_after, storage_key)
  WHERE delete_after IS NOT NULL AND storage_deleted_at IS NULL;
CREATE TABLE card_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  original_filename text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  storage_key text NOT NULL REFERENCES attachment_objects(storage_key),
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  storage_deleted_at timestamptz
);
CREATE UNIQUE INDEX card_attachments_storage_key_unique ON card_attachments(storage_key);
CREATE INDEX card_attachments_card_created_idx ON card_attachments(card_id, created_at, id);
CREATE INDEX card_attachments_cleanup_idx ON card_attachments(deleted_at, id)
  WHERE deleted_at IS NOT NULL AND storage_deleted_at IS NULL;
ALTER TABLE cards ADD COLUMN cover_attachment_id uuid;
ALTER TABLE cards ADD CONSTRAINT cards_cover_attachment_fk FOREIGN KEY (cover_attachment_id)
  REFERENCES card_attachments(id) ON DELETE SET NULL;
CREATE FUNCTION queue_deleted_attachment_object() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE attachment_objects SET delete_after = now(), storage_deleted_at = NULL
    WHERE storage_key = OLD.storage_key;
  RETURN OLD;
END;
$$;
CREATE TRIGGER card_attachment_object_cleanup BEFORE DELETE ON card_attachments
  FOR EACH ROW EXECUTE FUNCTION queue_deleted_attachment_object();
-- Only the server-side database owner/BYPASSRLS role accesses these tables.
-- No browser REST policies: membership checks are performed by the Fastify service.
ALTER TABLE attachment_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_attachments ENABLE ROW LEVEL SECURITY;
