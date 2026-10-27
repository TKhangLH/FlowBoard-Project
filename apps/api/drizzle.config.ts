import { defineConfig } from 'drizzle-kit';

// Generation only: never loads .env or connects to a database.
export default defineConfig({ schema: './src/db/schema.ts', out: './drizzle', dialect: 'postgresql' });
