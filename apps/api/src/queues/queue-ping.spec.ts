import { describe, expect, it, jest } from '@jest/globals';
import type { EmailTransport } from '../email/email-transport';
import type { RedisConfigService } from '../redis/redis-config.service';
import { DataExportQueueService } from './data-export-queue.service';
import { EmailQueueService } from './email-queue.service';

const disabled = { isEnabled: false } as RedisConfigService;

const services = [
  [
    'EmailQueueService',
    () => new EmailQueueService(disabled, {} as EmailTransport),
    'Email queue is not initialised',
  ],
  [
    'DataExportQueueService',
    () => new DataExportQueueService(disabled),
    'Data export queue is not initialised',
  ],
] as const;

describe.each(services)('%s.ping', (_, create, notInitialised) => {
  it('rejects when the queue did not start', async () => {
    const service = create();
    service.onModuleInit();

    await expect(service.ping()).rejects.toThrow(notInitialised);
  });

  it('reads the queue meta through Redis', async () => {
    const service = create();
    const getVersion = jest.fn(() => Promise.resolve('bullmq:6.7.10'));
    Object.assign(service, { queue: { getVersion } });

    await expect(service.ping()).resolves.toBeUndefined();
    expect(getVersion).toHaveBeenCalledTimes(1);
  });

  it('rejects when Redis does not answer', async () => {
    const service = create();
    Object.assign(service, {
      queue: {
        getVersion: () => Promise.reject(new Error('Connection is closed.')),
      },
    });

    await expect(service.ping()).rejects.toThrow('Connection is closed.');
  });
});
