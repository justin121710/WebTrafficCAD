import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4198/WebTrafficCAD/';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 3,
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { executablePath: process.env.CHROMIUM_PATH } } },
    { name: 'firefox', grepInvert: /@cdp/, use: { browserName: 'firefox', launchOptions: { executablePath: process.env.FIREFOX_PATH } } },
    { name: 'webkit', grepInvert: /@cdp/, use: { browserName: 'webkit', launchOptions: { executablePath: process.env.WEBKIT_PATH } } },
  ],
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4198 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
