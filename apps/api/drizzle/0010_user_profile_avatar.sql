-- PBI-043 additive upgrade: user profile avatar URL / data URI.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" text;
