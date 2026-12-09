import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
const databasePath = process.env.PAYSAFE_E2E_DATABASE ?? path.resolve('.cache/e2e-' + process.pid + '-' + Date.now() + '.sqlite');
process.env.PAYSAFE_E2E_DATABASE = databasePath;
export default defineConfig({
  testDir: './tests/e2e', fullyParallel: true, workers: 2, retries: process.env.CI ? 1 : 0, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5183', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1080 } } }],
  // PEY_* vacías: las pruebas nunca usan las credenciales reales del .env local.
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5183/api/health', reuseExistingServer: false, timeout: 30000, env: { NODE_ENV: 'test', DATABASE_URL: '', WEB_PORT: '5183', API_PORT: '3011', APP_ORIGIN: 'http://127.0.0.1:5183', DATABASE_PATH: databasePath, PEY_API_KEY: '', PEY_WEBHOOK_SECRET: '', PEY_BANK_ACCOUNT_ID: '', PEY_TEST_AMOUNT: '', AUTH_RATE_LIMIT: '200' } },
});
