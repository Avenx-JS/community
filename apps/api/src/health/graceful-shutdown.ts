import { Logger } from '@nestjs/common';
import { readPositiveInteger } from '../common/read-positive-integer';

export interface ClosableApp {
  close(): Promise<void>;
}

export interface ShutdownReadiness {
  markShuttingDown(): void;
}

export type ShutdownSignal = 'SIGTERM' | 'SIGINT';

export interface ShutdownProcess {
  readonly pid: number;
  once(signal: ShutdownSignal, listener: () => void): unknown;
  removeListener(signal: ShutdownSignal, listener: () => void): unknown;
  kill(pid: number, signal: ShutdownSignal): unknown;
  exit(code: number): unknown;
}

export interface GracefulShutdownOptions {
  delayMs?: number;
  process?: ShutdownProcess;
  sleep?: (ms: number) => Promise<void>;
  logger?: Pick<Logger, 'log' | 'error'>;
}

const SIGNALS: ShutdownSignal[] = ['SIGTERM', 'SIGINT'];

// Replaces app.enableShutdownHooks(), which closes the app as soon as the
// signal arrives. On SIGTERM, readiness answers 503 first; the app keeps
// serving for HEALTH_SHUTDOWN_DELAY_MS (5 s by default), so a load balancer
// polling GET /health/ready takes the instance out of rotation and in-flight
// requests finish. Then the app closes: lifecycle hooks run (SSE streams,
// queues and Redis close) and the HTTP server stops after its open requests.
// SIGINT (Ctrl+C) closes without the delay. A second signal during shutdown
// gets the default handling and ends the process at once.
export function registerGracefulShutdown(
  app: ClosableApp,
  readiness: ShutdownReadiness,
  options: GracefulShutdownOptions = {},
): void {
  const proc: ShutdownProcess = options.process ?? process;
  const delayMs =
    options.delayMs ?? readPositiveInteger('HEALTH_SHUTDOWN_DELAY_MS', 5000);
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const logger = options.logger ?? new Logger('GracefulShutdown');
  const listeners = new Map<ShutdownSignal, () => void>();

  const shutdown = async (signal: ShutdownSignal): Promise<void> => {
    for (const [other, listener] of listeners) {
      if (other !== signal) {
        proc.removeListener(other, listener);
      }
    }
    readiness.markShuttingDown();
    try {
      if (signal === 'SIGTERM') {
        logger.log(
          `SIGTERM received: readiness is down, closing in ${delayMs} ms`,
        );
        await sleep(delayMs);
      } else {
        logger.log(`${signal} received: closing`);
      }
      await app.close();
    } catch (error) {
      logger.error(
        `Shutdown failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      proc.exit(1);
      return;
    }
    // Our listener was registered with once(), so the signal now gets its
    // default handling and ends the process, as enableShutdownHooks() does.
    proc.kill(proc.pid, signal);
  };

  for (const signal of SIGNALS) {
    const listener = () => void shutdown(signal);
    listeners.set(signal, listener);
    proc.once(signal, listener);
  }
}
