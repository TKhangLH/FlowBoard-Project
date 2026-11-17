import Fastify from 'fastify';
import type pg from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailQueue } from '../src/email/contracts.js';
import { attachEmailRuntime } from '../src/email/runtime.js';
import { command, emailConfig, EmailQueueFake } from './email.fixture.js';

const mocks = vi.hoisted(() => ({ queue: undefined as EmailQueue | undefined, send: vi.fn(), close: vi.fn() }));
vi.mock('../src/email/queue.js', () => ({ createEmailQueue: () => mocks.queue }));
vi.mock('../src/email/provider.js', () => ({ createSmtpSender: () => ({ send: mocks.send, close: mocks.close }) }));
beforeEach(() => { vi.resetAllMocks(); mocks.queue = new EmailQueueFake(); });

describe('Fastify email lifecycle', () => {
  it('inject/ready never starts polling and prevents duplicate runtime attachment', async () => {
    const app = Fastify(); const maintain = vi.spyOn(mocks.queue!, 'maintain');
    attachEmailRuntime(app, {} as pg.Pool, emailConfig());
    await app.ready(); await app.inject('/health');
    expect(maintain).not.toHaveBeenCalled();
    expect(() => attachEmailRuntime(app, {} as pg.Pool, emailConfig())).toThrow('Email runtime already attached');
    await app.close(); expect(mocks.close).toHaveBeenCalledOnce();
  });
  it('drains a started worker before the earlier-registered pool shutdown hook', async () => {
    const order: string[] = []; const app = Fastify();
    app.addHook('onClose', async () => { order.push('pool'); });
    const worker = attachEmailRuntime(app, {} as pg.Pool, emailConfig());
    await app.ready(); await app.emailService.enqueue(command());
    let complete!: () => void;
    mocks.send.mockImplementation(() => new Promise<void>(resolve => { complete = resolve; }));
    mocks.close.mockImplementation(() => { order.push('smtp'); });
    worker.start(); worker.start();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledOnce());
    const closing = app.close(); await Promise.resolve();
    expect(order).toEqual([]);
    complete(); await closing;
    expect(order).toEqual(['smtp', 'pool']);
  });
});
