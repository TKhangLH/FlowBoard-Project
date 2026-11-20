-- PBI-049 additive migration; apply only after card_comments exists.
-- One row per comment/target; occurrences retain all display ranges.
CREATE TABLE "comment_mentions" (
  "comment_id" uuid NOT NULL,
  "target_key" text NOT NULL,
  "user_id" uuid,
  "display_name" text NOT NULL,
  "occurrences" jsonb NOT NULL,
  PRIMARY KEY ("comment_id", "target_key"),
  CONSTRAINT "comment_mentions_comment_id_card_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "card_comments"("id") ON DELETE CASCADE,
  CONSTRAINT "comment_mentions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL,
  CONSTRAINT "comment_mentions_occurrences_valid" CHECK (jsonb_typeof(occurrences) = 'array' AND jsonb_array_length(occurrences) > 0)
);
CREATE INDEX "comment_mentions_user_idx" ON "comment_mentions" ("user_id");
