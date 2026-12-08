import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the *production* build served under the same
// repository-style subpath GitHub Pages uses (/gym-tracker/).
const PORT = 4173;
const BASE_PATH = '/gym-tracker/';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    timezoneId: 'America/Los_Angeles',
    locale: 'en-US',
    trace: 'off',
  },
  projects: [
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    env: { BASE_PATH },
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
