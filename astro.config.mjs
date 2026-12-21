import { defineConfig } from 'astro/config';

// GitHub Pages project sites live at https://<user>.github.io/<repo>/.
// The deploy workflow sets SITE_URL and BASE_PATH from the repository automatically;
// the defaults below are only for local development and preview.
const site = process.env.SITE_URL ?? 'https://MS-98.github.io';
const base = process.env.BASE_PATH ?? '/MarinasBakingCorner';

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
