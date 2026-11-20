import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { InvitationService } from '../src/invitations/service.js';
import { InvitationError } from '../src/invitations/schema.js';
import { config, MemoryRepository } from './helpers.js';

async function failPreview(error: unknown) {
  const fail = async () => { throw error; };
  const service: InvitationService = { create: fail, list: fail, manage: fail, preview: fail, accept: fail };
  let logs = '';
  const app = await buildApp({ config: config(), repo: new MemoryRepository(), invitationService: service,
    logger: true, logStream: { write(line) { logs += line; } } });
  try {
    const response = await app.inject({ method: 'GET', url: `/api/invitations/${'A'.repeat(43)}` });
    return { status: response.statusCode, body: response.json(), logs };
  } finally { await app.close(); }
}

describe('invitation failure diagnostics using synthetic errors only', () => {
  it.each(['42P01', '42703', '42501', 'ECONNREFUSED'])(
    'records only allowlisted %s while retaining the generic HTTP response', async code => {
      const error = new Error('SYNTHETIC_PRIVATE_MESSAGE', { cause: {
        code, detail: 'SYNTHETIC_PRIVATE_DETAIL', query: 'SYNTHETIC_PRIVATE_QUERY',
        parameters: ['SYNTHETIC_PRIVATE_PARAMETER'],
      } });
      const result = await failPreview(error);
      expect(result.status).toBe(503);
      expect(result.body).toEqual({ error: { code: 'SERVICE_UNAVAILABLE',
        message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.' } });
      const events = result.logs.split('\n').filter(Boolean).map(line => JSON.parse(line));
      expect(events.find(event => event.event === 'invitation_request_failed'))
        .toMatchObject({ code, step: 'request' });
      expect(result.logs).not.toContain('SYNTHETIC_PRIVATE');
      expect(JSON.stringify(result.body)).not.toContain(code);
    });

  it('does not log arbitrary codes or error properties', async () => {
    const result = await failPreview({ code: 'SYNTHETIC_PRIVATE_CODE', message: 'SYNTHETIC_PRIVATE_MESSAGE' });
    const event = result.logs.split('\n').filter(Boolean).map(line => JSON.parse(line))
      .find(entry => entry.event === 'invitation_request_failed');
    expect(event).toMatchObject({ code: 'UNKNOWN', step: 'request' });
    expect(result.logs).not.toContain('SYNTHETIC_PRIVATE');
  });

  it.each([403, 404, 410])('preserves expected %s business failures', async status => {
    const result = await failPreview(new InvitationError(status, 'Synthetic invitation failure', 'SYNTHETIC_BUSINESS_ERROR'));
    expect(result.status).toBe(status);
    expect(result.body).toEqual({ error: { code: 'SYNTHETIC_BUSINESS_ERROR', message: 'Synthetic invitation failure' } });
    expect(result.logs).not.toContain('invitation_request_failed');
  });
});
