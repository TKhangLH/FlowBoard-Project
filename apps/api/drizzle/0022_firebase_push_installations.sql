-- Firebase Cloud Messaging browser installations (FID) used for Web Push.
CREATE TABLE IF NOT EXISTS "firebase_push_installations" (
  "fid" text PRIMARY KEY,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "firebase_push_installations_fid_length"
    CHECK (char_length("fid") BETWEEN 20 AND 128)
);

CREATE INDEX IF NOT EXISTS "idx_firebase_push_installations_user"
  ON "firebase_push_installations" ("user_id");
