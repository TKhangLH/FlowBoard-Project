import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { createPasswords } from '../src/password.js';
import { readConfig } from '../src/config.js';
import { users } from '../src/db/schema.js';
import { requireIsolatedDatabase } from '../src/db/safety.js';

async function run() {
  const databaseUrl = requireIsolatedDatabase(process.env, 'local');
  const input = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()),
    name: z.string().trim().min(1).max(200), password: z.string().min(8).max(1024)
      .regex(/[A-Z]/).regex(/[a-z]/).regex(/\d/).regex(/[^\w\s]/) }).safeParse({
    email: process.env.AUTH_LOCAL_USER_EMAIL, name: process.env.AUTH_LOCAL_USER_NAME,
    password: process.env.AUTH_LOCAL_USER_PASSWORD,
  });
  if (!input.success) throw new Error('Invalid local account input');
  const passwords = await createPasswords(readConfig(process.env).argon2);
  const passwordHash = await passwords.hash(input.data.password);
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  try {
    await drizzle(pool).insert(users).values({ id: randomUUID(), email: input.data.email,
      fullName: input.data.name, passwordHash, emailVerifiedAt: null });
  } finally { await pool.end(); }
}
run().then(() => console.log('Local account created (details withheld).')).catch(() => {
  console.error('Local account creation failed (details withheld).'); process.exitCode = 1;
});
