import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: 0,
  use: { baseURL: 'http://127.0.0.1:4179', trace: 'retain-on-failure', channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-web', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4179 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4179',
    reuseExistingServer: false,
    env: { VITE_API_URL: '', VITE_CRISP_WEBSITE_ID: 'browser-test', VITE_SENTRY_DSN: '', VITE_GOOGLE_CLIENT_ID: '', VITE_FACEBOOK_APP_ID: '', VITE_TURNSTILE_SITE_KEY: '' },
  },
});
