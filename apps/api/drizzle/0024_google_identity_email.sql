ALTER TABLE "google_identities" ADD COLUMN IF NOT EXISTS "email" text;

UPDATE "google_identities" AS identity
SET "email" = lower(btrim(account."email"))
FROM "users" AS account
WHERE identity."user_id" = account."id" AND identity."email" IS NULL;
