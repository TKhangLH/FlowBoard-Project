import { expect, it, vi } from 'vitest';
import { report } from '../src/backup/report.js';
it('sends only safe status, reports webhook failure without leaking its URL', async () => {
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const fetcher = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 500 }));
  try {
    await expect(report('FAILED DUMP PG_COMMAND_FAILED run=12', { BACKUP_ALERT_WEBHOOK: 'https://example.invalid/synthetic-secret' }, fetcher)).rejects.toThrow('NOTIFY_FAILED');
    expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({ text: 'FAILED DUMP PG_COMMAND_FAILED run=12' });
    expect(output.mock.calls.flat().join(' ')).not.toContain('synthetic-secret');
  } finally { output.mockRestore(); }
});
