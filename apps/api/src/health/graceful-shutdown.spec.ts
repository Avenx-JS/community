import { describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import {
  registerGracefulShutdown,
  type ShutdownProcess,
  type ShutdownSignal,
} from './graceful-shutdown';

class FakeProcess extends EventEmitter implements ShutdownProcess {
  readonly pid = 4242;
  readonly kill = jest.fn((pid: number, signal: ShutdownSignal) => {
    void pid;
    void signal;
    return true;
  });
  readonly exit = jest.fn((code: number) => {
    void code;
    return undefined;
  });
}

function setup(options: { closeFails?: boolean } = {}) {
  const proc = new FakeProcess();
  const events: string[] = [];
  let finishSleep: () => void = () => undefined;
  const sleep = jest.fn(
    (ms: number) =>
      new Promise<void>((resolve) => {
        events.push(`sleep ${ms}`);
        finishSleep = resolve;
      }),
  );
  const app = {
    close: jest.fn(() => {
      events.push('close');
      return options.closeFails
        ? Promise.reject(new Error('close failed'))
        : Promise.resolve();
    }),
  };
  const readiness = {
    markShuttingDown: jest.fn(() => {
      events.push('not ready');
    }),
  };
  const logger = { log: jest.fn(), error: jest.fn() };

  registerGracefulShutdown(app, readiness, {
    delayMs: 5000,
    process: proc,
    sleep,
    logger,
  });
  return {
    proc,
    app,
    readiness,
    logger,
    events,
    finishSleep: () => finishSleep(),
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('registerGracefulShutdown', () => {
  it('on SIGTERM marks readiness down, waits, closes, then re-raises the signal', async () => {
    const { proc, app, events, finishSleep } = setup();

    proc.emit('SIGTERM');
    await flush();

    expect(events).toEqual(['not ready', 'sleep 5000']);
    expect(app.close).not.toHaveBeenCalled();

    finishSleep();
    await flush();

    expect(events).toEqual(['not ready', 'sleep 5000', 'close']);
    expect(proc.kill).toHaveBeenCalledWith(4242, 'SIGTERM');
    expect(proc.exit).not.toHaveBeenCalled();
  });

  it('on SIGINT closes without the delay', async () => {
    const { proc, events } = setup();

    proc.emit('SIGINT');
    await flush();

    expect(events).toEqual(['not ready', 'close']);
    expect(proc.kill).toHaveBeenCalledWith(4242, 'SIGINT');
  });

  it('leaves a second signal to the default handler', async () => {
    const { proc } = setup();

    proc.emit('SIGTERM');
    await flush();

    expect(proc.listenerCount('SIGTERM')).toBe(0);
    expect(proc.listenerCount('SIGINT')).toBe(0);
  });

  it('exits with 1 when closing fails', async () => {
    const { proc, logger } = setup({ closeFails: true });

    proc.emit('SIGINT');
    await flush();

    expect(logger.error).toHaveBeenCalledWith('Shutdown failed: close failed');
    expect(proc.exit).toHaveBeenCalledWith(1);
    expect(proc.kill).not.toHaveBeenCalled();
  });
});
