import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';
// First: it sets the port that the next import reads.
import './support/deployment-port.ts';
import flow from './playwright.config.ts';

// The production build behind the real nginx, from docker-compose.yml (profile
// "proxy"). See README.md, "Deployment test".
const URL = process.env['E2E_DEPLOYMENT_URL'] ?? 'http://localhost:8080';
const [api] = Array.isArray(flow.webServer) ? flow.webServer : [];
if (!api) {
  throw new Error('playwright.config.ts must start the API first');
}

/** With E2E_DEPLOYMENT_URL, a running platform with the data of support/seed.ts is tested. */
const external = !!process.env['E2E_DEPLOYMENT_URL'];

export default defineConfig({
  ...flow,
  testMatch: '**/deployment.check.ts',
  globalSetup: external ? undefined : './support/seed.ts',
  // The last test stops the renderer, so a repetition could only fail.
  retries: 0,
  use: { ...flow.use, baseURL: URL },
  webServer: external
    ? []
    : [
        { ...api, env: { ...api.env, TRUST_PROXY_HOPS: '1' } },
        {
          name: 'Proxy',
          command: 'npm --prefix apps/web run build && docker compose --profile proxy up proxy web',
          cwd: resolve(import.meta.dirname, '../../..'),
          // Answers 503 until the renderer is up.
          url: URL,
          reuseExistingServer: false,
          timeout: 300_000,
          gracefulShutdown: { signal: 'SIGTERM', timeout: 20_000 },
        },
      ],
});
