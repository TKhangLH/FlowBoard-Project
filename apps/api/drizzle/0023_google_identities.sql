CREATE TABLE IF NOT EXISTS "google_identities" (
  "subject" text PRIMARY KEY,
  "user_id" uuid NOT NULL,
  CONSTRAINT "google_identities_user_id_unique" UNIQUE ("user_id"),
  CONSTRAINT "google_identities_user_id_users_id_fk" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE CASCADE
);
