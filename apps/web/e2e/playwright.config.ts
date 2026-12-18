import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';
import { API_PORT, API_URL, DATABASE, MYSQL, WEB_PORT, WEB_URL } from './support/environment.ts';

const ci = !!process.env['CI'];
const web = resolve(import.meta.dirname, '..');

/**
 * The whole flow in a browser: the web client from "ng serve", the compiled
 * API, and a scratch MySQL database built anew on every run. Needs a MySQL
 * server (MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD) whose user may
 * create and drop databases. See README.md, "End-to-end tests".
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.e2e.ts',
  outputDir: 'results',
  globalSetup: './support/seed.ts',
  // One database for all tests: they run in order, one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['html', { outputFolder: 'report', open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      name: 'API',
      command:
        'npm --prefix ../api run build && node e2e/support/prepare-database.ts && node ../api/dist/main.js',
      cwd: web,
      url: `${API_URL}/health/ready`,
      // Never an API that is already running: it would not use the scratch database.
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        PORT: String(API_PORT),
        MYSQL_HOST: MYSQL.host,
        MYSQL_PORT: String(MYSQL.port),
        MYSQL_USER: MYSQL.user,
        MYSQL_PASSWORD: MYSQL.password,
        MYSQL_DATABASE: DATABASE,
        E2E_MYSQL_DATABASE: DATABASE,
        REDIS_ENABLED: 'false',
        // ng serve speaks HTTP.
        AUTH_COOKIE_SECURE: 'false',
        // One comment per account every 30 seconds would slow the flow down.
        API_CONTENT_COOLDOWN_MAX: '100',
        MEDIA_STORAGE: 'local',
        MEDIA_LOCAL_DIR: resolve(web, 'e2e/results/media'),
      },
    },
    {
      name: 'Web',
      command: `npx ng serve --port ${WEB_PORT} --proxy-config e2e/proxy.conf.json`,
      cwd: web,
      url: WEB_URL,
      reuseExistingServer: !ci,
      timeout: 180_000,
      // For the pages that "ng serve" renders on the server.
      env: { NG_CLI_ANALYTICS: 'false', WEB_PUBLIC_URL: WEB_URL, API_INTERNAL_URL: API_URL },
    },
  ],
});
