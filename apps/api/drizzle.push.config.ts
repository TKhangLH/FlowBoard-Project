import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";
import { resolve } from "node:path";

// Script chạy từ apps/api; nạp .env tại root mà không in bí mật.
config({
  path: resolve(process.cwd(), "../../.env"),
  override: false,
  quiet: true,
});

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for db:push (value withheld).");
}

try {
  const url = new URL(databaseUrl);

  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error();
  }
} catch {
  throw new Error(
    "Invalid PostgreSQL DATABASE_URL for db:push (value withheld).",
  );
}

// strict/verbose yêu cầu xác nhận và hiển thị SQL, không phải dry-run.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  dbCredentials: {
    url: databaseUrl,
  },
  schemaFilter: ["public"],
  tablesFilter: [
    "users",
    "login_attempts",
    "refresh_tokens",
    "workspaces",
    "workspace_members",
  ],
  strict: true,
  verbose: true,
});
