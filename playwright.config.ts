import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4198/WebTrafficCAD/';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4198 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
