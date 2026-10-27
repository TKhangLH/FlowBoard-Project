import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { Config } from './config.js';

export async function createPasswords(options: Config['argon2']) {
  const hash = (password: string) => argon2.hash(password, { ...options, type: argon2.argon2id });
  const dummy = await hash(randomBytes(32).toString('hex'));
  return {
    hash,
    async verify(password: string, stored: string | null) {
      const matches = await argon2.verify(stored ?? dummy, password);
      return stored !== null && matches;
    },
  };
}
export type Passwords = Awaited<ReturnType<typeof createPasswords>>;
