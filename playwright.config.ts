import { defineConfig } from '@playwright/test';

// Mock-mode tests (no backend): builds the site WITHOUT PUBLIC_API_URL and serves it on port 4322
// (so it never clashes with `npm run dev` on 4321), under the same /<repo>/ subpath GitHub Pages will use.
// The tests against the real local Worker use playwright.api.config.ts instead.
// Uses the Google Chrome already installed on this computer (no browser download).
export default defineConfig({
  testDir: 'tests',
  testMatch: 'site.spec.ts',
  reporter: 'list',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:4322',
    channel: 'chrome',
  },
  webServer: {
    command: 'npm run build && npx astro preview --port 4322 --ignore-lock',
    env: { PUBLIC_API_URL: '' },
    url: 'http://localhost:4322/MarinasBakingCorner/',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
