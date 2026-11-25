CREATE TABLE IF NOT EXISTS "view_types" (
	"id" varchar(50) PRIMARY KEY NOT NULL,
	"code" varchar(20) NOT NULL UNIQUE,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);

INSERT INTO "view_types" ("id", "code", "name", "is_active")
VALUES
  ('kanban', 'VIEW_KANBAN', 'Bảng Kanban', true),
  ('table', 'VIEW_TABLE', 'Dạng Bảng', true),
  ('list', 'VIEW_LIST', 'Dạng Danh sách', true),
  ('calendar', 'VIEW_CALENDAR', 'Dạng Lịch', true)
ON CONFLICT ("id") DO UPDATE SET
  "code" = EXCLUDED."code",
  "name" = EXCLUDED."name",
  "is_active" = EXCLUDED."is_active";

CREATE TABLE IF NOT EXISTS "user_board_view_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"view_type_id" varchar(50) NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_last_active" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_user_board_view" UNIQUE("user_id","board_id","view_type_id"),
	CONSTRAINT "user_board_view_configs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "user_board_view_configs_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "user_board_view_configs_view_type_id_view_types_id_fk" FOREIGN KEY ("view_type_id") REFERENCES "public"."view_types"("id") ON DELETE restrict ON UPDATE no action
);

CREATE INDEX IF NOT EXISTS "idx_user_board_view_configs_user_board" ON "user_board_view_configs" USING btree ("user_id","board_id");
