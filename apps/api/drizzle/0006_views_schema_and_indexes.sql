ALTER TABLE "lists" ADD COLUMN "is_archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "is_archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_lists_board_position" ON "lists" USING btree ("board_id","position");--> statement-breakpoint
CREATE INDEX "idx_lists_board_archived" ON "lists" USING btree ("board_id","is_archived");--> statement-breakpoint
CREATE INDEX "idx_cards_due_date" ON "cards" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "idx_cards_list_due_date" ON "cards" USING btree ("list_id","due_date");--> statement-breakpoint
CREATE INDEX "idx_cards_list_title" ON "cards" USING btree ("list_id","title");--> statement-breakpoint
CREATE INDEX "idx_cards_list_created_at" ON "cards" USING btree ("list_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_cards_list_archived" ON "cards" USING btree ("list_id","is_archived");--> statement-breakpoint
CREATE INDEX "idx_card_assignees_user_id" ON "card_assignees" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_card_assignees_board_user_card" ON "card_assignees" USING btree ("board_id","user_id","card_id");

