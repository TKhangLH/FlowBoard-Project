import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { attachAttachmentCleanup } from '../src/attachments/runtime.js';

afterEach(() => vi.useRealTimers());
it('cleanup starts on listen, avoids overlapping sweeps, and drains before the Pool close hook', async () => {
  const app = Fastify();
  const poolClosed = vi.fn();
  let complete!: () => void;
  const cleanup = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
  // Same reverse close-hook registration order as index.ts.
  app.addHook('onClose', async () => { poolClosed(); });
  attachAttachmentCleanup(app, { cleanup });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    await app.listen({ host: '127.0.0.1', port: 0 });
    expect(cleanup).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120000);
    expect(cleanup).toHaveBeenCalledTimes(1);
    complete(); await Promise.resolve(); await Promise.resolve();
    await vi.advanceTimersByTimeAsync(60000);
    expect(cleanup).toHaveBeenCalledTimes(2);
    const closing = app.close(); await new Promise(resolve => setImmediate(resolve));
    expect(poolClosed).not.toHaveBeenCalled();
    complete(); await closing;
    expect(poolClosed).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(120000); expect(cleanup).toHaveBeenCalledTimes(2);
  } finally { complete?.(); await app.close(); }
});
