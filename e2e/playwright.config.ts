import { defineConfig, devices } from '@playwright/test';

// E2E_PAGES=1 tests the static GitHub Pages build (no backend) served under its sub-path.
const PAGES = !!process.env.E2E_PAGES;
const PAGES_BASE = process.env.VITE_BASE ?? '/Microblading-Mariya-Peeva/';
const PORT = Number(process.env.E2E_PORT ?? (PAGES ? 4174 : 4173));
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}${PAGES ? PAGES_BASE : ''}`;

export default defineConfig({
  testDir: './tests',
  ...(PAGES ? { testMatch: 'pages.spec.ts' } : { testIgnore: 'pages.spec.ts' }),
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: './playwright-report' }]]
    : 'list',
  use: {
    baseURL,
    locale: 'bg-BG',
    timezoneId: 'Europe/Sofia',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  // Runs the production build: backend serves the built frontend and the API on one port.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : PAGES
      ? {
          // Static preview of frontend/dist, like GitHub Pages serves it.
          command: `npx vite preview --port ${PORT} --strictPort`,
          cwd: '../frontend',
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
          env: { VITE_BASE: PAGES_BASE },
        }
      : {
          command: 'node --disable-warning=ExperimentalWarning backend/dist/server.js',
          cwd: '..',
          url: `${baseURL}/api/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
          env: {
            NODE_ENV: 'test',
            PORT: String(PORT),
            DATABASE_PATH: ':memory:',
            BOOKING_RATE_LIMIT: '1000',
            // Fake Supabase project the E2E build talks to (answered by mockSupabase()).
            SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321',
          },
        },
});
