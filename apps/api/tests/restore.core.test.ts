import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { archiveCounts, checkArchive, destination, compareCounts, latest, safeReport } from '../src/restore/core.js';
const key = (run: string) => `db/staging/flowboard_staging_2026-11-25T02-17-00Z_run-${run}_attempt-1.dump`;
const bytes = Buffer.from('PGDMP synthetic');
const manifest = () => ({ schemaVersion: 1, key: key('10'), archiveBytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' });
it('TC01 orders numeric runs and TC02 rejects empty bucket', () => {
  expect(latest([key('9'), key('10')], 'db/staging/', 'staging')).toBe(key('10'));
  expect(() => latest([], 'db/staging/', 'staging')).toThrow('NO_BACKUP');
});
it('TC04/06 validates PBI004 manifest and custom bytes', () => {
  expect(() => checkArchive(key('10'), manifest(), bytes)).not.toThrow();
  expect(() => checkArchive(key('10'), { ...manifest(), schemaVersion: 2 }, bytes)).toThrow();
});
it.each([
  ['TC07 empty', Buffer.alloc(0), manifest()],
  ['TC08 checksum', Buffer.from('PGDMP corrupted'), manifest()],
  ['TC09 format', bytes, { ...manifest(), archiveFormat: 'sql' }],
])('%s is rejected', (_label, data, meta) => expect(() => checkArchive(key('10'), meta, data)).toThrow());
const id = 'a'.repeat(32);
it('TC11 permits explicit loopback disposable URI', () => {
  expect(destination(`postgresql://flowboard_disposable@127.0.0.1:5433/flowboard_restore_${id}`, id).port).toBe('5433');
});
it.each(['postgresql://actor@prod.example/db', 'postgresql://actor@staging.example/db',
  'postgresql://actor@localhost/db', `postgresql://flowboard_disposable@127.0.0.1:5433/flowboard_restore_${id}?host=prod`, 'invalid'])
  ('TC12/13/15 rejects ambiguous/remote/override URI %s', uri => expect(() => destination(uri, id)).toThrow('UNSAFE_DESTINATION'));
const copy = (table: string, data = '1\n2\n') => `COPY public.${table} (id) FROM stdin;\n${data}\\.\n`;
it('TC22 counts COPY rows including escaped newlines', () => {
  const counts = archiveCounts(['users', 'workspaces', 'boards', 'cards'].map(t => copy(t, 'escaped\\nvalue\n')).join(''));
  expect(counts).toEqual({ users: 1, workspaces: 1, boards: 1, cards: 1 });
  expect(compareCounts(counts, counts).every(row => row.status === 'PASS')).toBe(true);
});
it('TC23/24 mismatched and missing tables fail comparison', () => {
  expect(compareCounts({ users: 1, workspaces: 2, boards: 3, cards: 4 }, { users: 9 }).every(row => row.status === 'FAIL')).toBe(true);
});
it.each(['', copy('users'), ['users', 'workspaces', 'boards', 'cards'].map(t => copy(t)).join('') + copy('users'),
  ['users', 'workspaces', 'boards', 'cards'].map(t => copy(t)).join('').slice(0, -3)])
  ('TC25 blocks absent/ambiguous/incomplete snapshot evidence %#', sql => expect(() => archiveCounts(sql)).toThrow('COUNTS_UNAVAILABLE'));
it('TC16/31 withholds raw errors and credentials', () => {
  const report = safeReport('FAIL', new Error('postgresql://user:secret@host/db'));
  expect(JSON.stringify(report)).not.toContain('secret');
  expect(report.code).toBe('INTERNAL');
});
