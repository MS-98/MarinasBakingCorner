import { defineConfig } from '@playwright/test';

// End-to-end tests against the REAL voting Worker and a local D1 database (no Cloudflare account).
// Starts a fresh local Worker on port 8787, builds the site pointed at it, and serves it on 4322.
// Run with: npm run test:e2e
// With E2E_API_URL set, the same checks run against the separate Cloudflare test Worker instead.
const cloud = process.env.E2E_API_URL;
if (cloud && !/^https:\/\/mbc-votes-test\.[a-z0-9-]+\.workers\.dev$/.test(cloud)) {
  throw new Error('E2E_API_URL must be the test Worker (https://mbc-votes-test.…workers.dev), never the real one.');
}

export default defineConfig({
  testDir: 'tests',
  testMatch: 'api.spec.ts',
  // Its own results folder, so it doesn't delete the screenshots saved by `npm test`.
  outputDir: 'test-results/e2e',
  reporter: 'list',
  timeout: 30_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4322',
    channel: 'chrome',
  },
  webServer: [
    ...(cloud ? [] : [{
      command: 'node scripts/local-worker.mjs --fresh --state .wrangler/e2e-state --port 8787',
      url: 'http://localhost:8787/api/results',
      reuseExistingServer: false,
      timeout: 120_000,
    }]),
    {
      command: 'npm run build && npx astro preview --port 4322 --ignore-lock',
      url: 'http://localhost:4322/MarinasBakingCorner/',
      env: { PUBLIC_API_URL: cloud ?? 'http://localhost:8787' },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
