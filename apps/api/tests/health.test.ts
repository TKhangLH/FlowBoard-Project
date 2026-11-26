import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createDatabaseHealthCheck, HEALTH_DB_TIMEOUT_MS } from '../src/health.js';
import { config, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

describe('[PBI-005] GET /health database connectivity check', () => {
  it('trả 200 với định dạng cũ và Cache-Control: no-store khi DB khỏe', async () => {
    const query = vi.fn(async (sql: string) => {
      expect(sql).toBe('SELECT 1');
      return { rows: [{ '?column?': 1 }] };
    });
    const checkDatabase = createDatabaseHealthCheck({ query });

    const app = await buildApp({
      config: config(),
      repo: new MemoryRepository(),
      checkDatabase,
    });
    apps.push(app);

    const res = await app.inject('/health');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({ data: { status: 'FlowBoard API is running' } });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('trả 503 DATABASE_UNAVAILABLE khi DB lỗi và không rò rỉ thông tin nhạy cảm trong response lẫn log', async () => {
    const logs: string[] = [];
    const secretConnectionString = 'postgresql://postgres:SuperSecretPass@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres';
    const checkDatabase = createDatabaseHealthCheck({
      query: async () => {
        throw Object.assign(new Error(`connect ECONNREFUSED ${secretConnectionString} PostgreSQL 15.8`), {
          code: 'ECONNREFUSED',
        });
      },
    });

    const app = await buildApp({
      config: config(),
      repo: new MemoryRepository(),
      checkDatabase,
      logger: true,
      logStream: { write: line => { logs.push(line); } },
    });
    apps.push(app);

    const res = await app.inject('/health');
    expect(res.statusCode).toBe(503);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Không thể kết nối cơ sở dữ liệu.',
      },
    });
    expect(res.body).not.toContain(secretConnectionString);
    expect(res.body).not.toContain('SuperSecretPass');
    expect(res.body).not.toContain('PostgreSQL 15.8');

    const logDump = logs.join('\n');
    expect(logDump).toContain('health_check_failed');
    expect(logDump).toContain('ECONNREFUSED');
    expect(logDump).not.toContain('SuperSecretPass');
    expect(logDump).not.toContain(secretConnectionString);
  });

  it('trả 503 khi truy vấn DB bị treo vượt quá ngưỡng timeout và không gây unhandled rejection', async () => {
    let rejectLate!: (err: Error) => void;
    const checkDatabase = createDatabaseHealthCheck(
      {
        query: () =>
          new Promise((_, reject) => {
            rejectLate = reject;
          }),
      },
      25,
    );

    const app = await buildApp({
      config: config(),
      repo: new MemoryRepository(),
      checkDatabase,
    });
    apps.push(app);

    const res = await app.inject('/health');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Không thể kết nối cơ sở dữ liệu.',
      },
    });

    // Mô phỏng query reject muộn sau khi đã timeout -> không được làm crash tiến trình
    rejectLate(new Error('Late socket closed'));
    await new Promise(resolve => setTimeout(resolve, 10));
  });

  it('giữ nguyên giá trị mặc định timeout 3 giây và từ chối cấu hình timeout không hợp lệ', () => {
    expect(HEALTH_DB_TIMEOUT_MS).toBe(3000);
    expect(() => createDatabaseHealthCheck({ query: async () => ({}) }, 0)).toThrow('Invalid health check timeout');
    expect(() => createDatabaseHealthCheck({ query: async () => ({}) }, 30001)).toThrow('Invalid health check timeout');
  });
});
