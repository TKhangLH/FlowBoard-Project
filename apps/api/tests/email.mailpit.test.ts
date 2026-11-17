import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readEmailConfig } from '../src/email/config.js';
import { createEmailQueue } from '../src/email/queue.js';
import { createEmailService } from '../src/email/service.js';
import { createSmtpSender } from '../src/email/provider.js';
import { EmailWorker } from '../src/email/worker.js';
import { requirePbi041Database } from './pbi041-disposable-guard.js';

// Explicit opt-in only; no dotenv, shared DB, mock sender or unfiltered inbox reads.
describe.skipIf(process.env.PBI041_MAILPIT !== 'true')('PBI-041 real Mailpit delivery', () => {
  let pool: pg.Pool;
  let worker: EmailWorker;
  let service: ReturnType<typeof createEmailService>;
  let runId: string;
  let artifactDirectory: URL;
  const config = readEmailConfig({
    NODE_ENV: 'test', EMAIL_ENV: 'local', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025',
    MAIL_FROM: 'flowboard-qa@example.invalid', EMAIL_APP_URL: 'http://127.0.0.1:5173',
    EMAIL_PAYLOAD_KEY: randomBytes(32).toString('base64'), MAIL_QUEUE_BATCH_SIZE: '1',
  });
  const api = 'http://127.0.0.1:8025/api/v1';
  async function getJson(path: string) {
    const response = await fetch(`${api}${path}`, { signal: AbortSignal.timeout(5000) });
    expect(response.status).toBe(200);
    return response.json();
  }
  beforeAll(async () => {
    const guarded = requirePbi041Database(process.env);
    runId = guarded.runId;
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false,
      connectionTimeoutMillis: 3000, options: '-c statement_timeout=10000 -c lock_timeout=3000' });
    expect((await pool.query('SELECT run_id FROM pbi041_disposable_marker')).rows).toEqual([{ run_id: runId }]);
    expect((await pool.query("SELECT current_setting('cluster_name') AS cluster")).rows[0].cluster)
      .toBe(`flowboard_pbi041_${runId}`);
    await pool.query(await readFile(new URL('../drizzle/0007_email_jobs.sql', import.meta.url), 'utf8'));
    const queue = createEmailQueue(pool, config);
    service = createEmailService(queue, config);
    worker = new EmailWorker(queue, createSmtpSender(config), config);
    artifactDirectory = new URL(`../../../.cache/qa-pbi041-mailpit-${runId}/`, import.meta.url);
    await mkdir(artifactDirectory, { recursive: true });
    console.log(`Mailpit evidence: .cache/qa-pbi041-mailpit-${runId}/`);
  });
  afterAll(async () => {
    try { await worker?.stop(); } finally { await pool?.end(); }
  });

  it.each(['reset_password', 'invitation'] as const)('%s: DB → worker → SMTP → Mailpit', async type => {
    const recipient = `pbi041-${type}-${runId}@example.invalid`;
    const search = `/search?query=${encodeURIComponent(`to:${recipient}`)}`;
    expect((await getJson(search)).messages).toHaveLength(0);
    // Synthetic action token with reserved characters exercises URL encoding over SMTP.
    const token = `qa-only-${runId}+/=&?`;
    const boardName = 'Kế hoạch tiếng Việt & <QA> "Tháng 11"';
    const accepted = await service.enqueue({ recipient, token,
      expiresAt: new Date(Date.now() + 3600_000), idempotencyKey: `mailpit:${runId}:${type}`,
      ...(type === 'invitation' ? { type, boardName } : { type }),
    });
    expect(accepted.status).toBe('accepted');
    const before = (await pool.query('SELECT id, job_type AS type, recipient, status, attempts, payload_ciphertext FROM email_jobs WHERE id=$1', [accepted.jobId])).rows[0];
    expect(before).toMatchObject({ id: accepted.jobId, type, recipient, status: 'pending', attempts: 0 });
    expect(before.payload_ciphertext).toBeTruthy();
    expect(before.payload_ciphertext).not.toContain(token);

    await worker.runOnce();
    const after = (await pool.query(`SELECT id, job_type AS type, recipient, status, attempts, last_error_code,
      payload_ciphertext, locked_by, locked_until, updated_at FROM email_jobs WHERE id=$1`, [accepted.jobId])).rows[0];
    expect(after).toMatchObject({ status: 'sent', attempts: 1, last_error_code: null,
      payload_ciphertext: null, locked_by: null, locked_until: null });
    let matches: { ID: string }[] = [];
    for (let n = 0; n < 30; n++) {
      matches = (await getJson(search)).messages;
      if (matches.length) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(matches).toHaveLength(1);
    const message = await getJson(`/message/${encodeURIComponent(matches[0].ID)}`);
    // Inspect only a message identified by the unique synthetic recipient.
    expect(message.To.map((to: { Address: string }) => to.Address)).toEqual([recipient]);
    expect(message.From.Address).toBe(config.from);
    expect(message.MessageID.replace(/^<|>$/g, '')).toBe(`${accepted.jobId}@127.0.0.1`);
    const reset = type === 'reset_password';
    const subject = reset ? 'Đặt lại mật khẩu FlowBoard' : 'Lời mời tham gia Board trên FlowBoard';
    const action = reset ? 'Đặt lại mật khẩu' : 'Chấp nhận lời mời';
    expect(message.Subject).toBe(subject);
    expect(message.HTML).toContain('<html lang="vi">');
    expect(message.HTML).toContain('<meta charset="UTF-8">');
    for (const body of [message.HTML, message.Text]) {
      expect(body).toContain(subject);
      expect(body).toContain('Xin chào,');
      expect(body).toContain(action);
      expect(body).toContain('Liên kết có thời hạn. Vui lòng sử dụng trước khi hết hạn.');
      expect(body).toContain('FlowBoard — Nếu bạn không yêu cầu email này, vui lòng bỏ qua.');
      expect(body).not.toContain('\uFFFD');
    }
    if (reset) {
      expect(message.Text).toContain('Chúng tôi nhận được yêu cầu đặt lại mật khẩu tài khoản FlowBoard của bạn.');
    } else {
      expect(message.Text).toContain(`Bạn được mời tham gia Board “${boardName}”.`);
      expect(message.HTML).toContain('Kế hoạch tiếng Việt &amp; &lt;QA&gt; &quot;Tháng 11&quot;');
      expect(message.HTML).not.toContain('<QA>');
    }
    const htmlLink = message.HTML.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&');
    const textLink = message.Text.match(/http:\/\/127\.0\.0\.1:5173\/\S+/)[0];
    expect(htmlLink).toBe(textLink);
    const cta = new URL(htmlLink);
    expect(cta.origin).toBe(config.appUrl);
    expect(cta.pathname).toBe(reset ? '/reset-password' : '/invitations/accept');
    expect(cta.searchParams.get('token')).toBe(token);
    const rawResponse = await fetch(`${api}/message/${encodeURIComponent(matches[0].ID)}/raw`, { signal: AbortSignal.timeout(5000) });
    expect(rawResponse.status).toBe(200);
    const raw = await rawResponse.text();
    expect(raw).toMatch(/Content-Type: multipart\/alternative;/i);
    expect(raw).toMatch(/Content-Type: text\/plain; charset=utf-8/i);
    expect(raw).toMatch(/Content-Type: text\/html; charset=utf-8/i);
    expect(raw).toContain(`Message-ID: <${accepted.jobId}@127.0.0.1>`);
    await writeFile(new URL(`${type}.html`, artifactDirectory), message.HTML);
    await writeFile(new URL(`${type}.txt`, artifactDirectory), message.Text);
    await writeFile(new URL(`${type}.eml`, artifactDirectory), raw);
    await writeFile(new URL(`${type}.json`, artifactDirectory), JSON.stringify({
      runId, observedAt: new Date().toISOString(), smtp: '127.0.0.1:1025', mailpitApi: api,
      before: { ...before, payload_ciphertext: '[encrypted; verified nonempty]' }, after,
      mailpitId: matches[0].ID, messageId: message.MessageID, recipient, subject,
      checks: ['pending-before-worker', 'sent-attempts-1', 'terminal-payload-scrubbed',
        'unique-real-inbox-message', 'recipient', 'sender', 'stable-message-id', 'subject',
        'html-and-text', 'utf8-vietnamese', 'cta-origin-path-token', 'raw-multipart-alternative'],
    }, null, 2));
    console.log(JSON.stringify({ type, jobId: accepted.jobId, mailpitId: matches[0].ID,
      messageId: message.MessageID, status: after.status, attempts: after.attempts }));
  });
});
