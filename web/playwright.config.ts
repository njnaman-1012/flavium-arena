import { defineConfig, devices } from '@playwright/test';

// WebKit is the engine of Safari. It is close to an iPhone, but it is not one.
export default defineConfig({
  testDir: 'e2e',
  workers: 1, // the tests share one server
  timeout: 40_000,
  use: { baseURL: 'http://127.0.0.1:5000', trace: 'retain-on-failure' },
  projects: [{ name: 'iPhone', use: devices['iPhone 13'] }],
  webServer: {
    command: 'npm run serve', url: 'http://127.0.0.1:5000', reuseExistingServer: true,
    timeout: 90_000,
  },
});
