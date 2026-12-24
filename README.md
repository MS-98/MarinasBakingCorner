# Marina's Baking Corner

A small two-language (English / Armenian) baking website: the **Recipe Book** and the
**Nor Tari Cookie Awards** voting page. The site is plain static pages (Astro) for free hosting on
GitHub Pages; votes and private comments go to a small free Cloudflare Worker with a D1 database.

**Website:** https://MS-98.github.io/MarinasBakingCorner/ (printed on the QR codes, so it must not change)

**Status:** the eight real Nor Tari sweets, their illustrations and all eight full recipes are in
(English and Armenian). The voting
page says "Voting isn't open yet" until voting is opened (`docs/DEPLOYMENT.md`, section 3).

> **This folder, `~/MarinasBakingCorner-site`, is the one to work in.** Make every recipe, photo,
> illustration, translation and fix here, then commit and `git push`: that updates the live site.
> The older `~/MarinasBakingCorner` folder is a private archive of the original development. It is not
> connected to GitHub and is not kept in sync; don't edit it or copy files between the two.
>
> The only remote is the personal account's repository:
> `git@github-ms98:MS-98/MarinasBakingCorner.git` (check with `git remote -v` and `ssh -T git@github-ms98`).
> Keep original photographs in `private/photos/`. Everything in `private/` stays off GitHub.

| Guide | What it covers |
|---|---|
| [`docs/CONTENT_GUIDE.md`](docs/CONTENT_GUIDE.md) | Sweets, illustrations, recipes, sources, nutrition, collections, translations |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Free hosting setup, the one secret, live-site checklist, QR code, rollback |

## Open the website locally (VS Code)

1. Open this folder in VS Code, then **Terminal → New Terminal**.
2. First time only: `npm install`
3. `npm run dev`, then open **http://localhost:4321/MarinasBakingCorner/** (Ctrl+click the link).
   The site lives under `/MarinasBakingCorner/` because that is how GitHub Pages will serve it.
4. Stop with **Ctrl+C**. If it says it is running *in the background*, use `npx astro dev stop`.

Pages reload automatically when you save a file.

In this mode voting uses a **local demo**: votes stay in your browser and are mixed with 24 made-up
sample voters (the results page says "sample"). Nothing is sent anywhere.

**On your phone** (same Wi-Fi): `npm run dev -- --host`, then open the "Network" address it prints,
adding `/MarinasBakingCorner/` at the end.

### With the real voting backend, still on this computer
Two terminals:
```bash
npm run worker:dev     # terminal 1: the Worker + a local database on http://localhost:8787
npm run dev:api        # terminal 2: the site, sending votes to that Worker
```
Votes are kept in `.wrangler/dev-state/` (never uploaded). Start again from an empty database with
`node scripts/local-worker.mjs --fresh`. Read the local comments with `npm run export:comments:local`.

### Handy tricks while reviewing
- **Start over as a new guest:** developer tools (F12) → Application → Local storage → clear it,
  or use a private window.
- **See the "could not send" message** (demo mode): open `…/en/awards/?mockFail` and submit.
- **See the locked results page:** open `…/en/results/` in a private window.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Local site with live reload (demo voting) |
| `npm run worker:dev` · `npm run dev:api` | Local Worker + database, and the site connected to it |
| `npm run check` | Type checks for the site and the Worker |
| `npm run build` | Type check, then build the final site into `dist/` |
| `npm test` | Browser checks in demo mode, plus screenshots in `test-results/screenshots/` |
| `npm run test:worker` | Backend checks against the real Worker and a fresh local database |
| `npm run test:e2e` | Browser checks against the real Worker and a fresh local database |
| `npm run test:all` | All of the above |
| `npm run export:comments` | Owner only: private comments from the **live** database → `private/comments-….csv` |
| `npm run export:comments:local` | The same, from the local development database |
| `npm run check:production` | Owner only: is voting open or closed, and how many votes are stored (writes nothing) |
| `npm run test:cloud -- <test address>` | Checks on the separate Cloudflare **test** Worker (see `docs/DEPLOYMENT.md`, section 3) |
| `npm run backup:db` | Owner only: full backup of the live database → `private/votes-backup-….sql` |

The test commands start their own servers on ports 4322 and 8787: stop `npm run worker:dev` first.
Browser tests use the Google Chrome installed on this computer.

## Where things live

| To change… | Edit |
|---|---|
| Sweets (names, icons, order) and the voting questions | `src/data/awards.json` |
| Interface text (both languages) | `src/i18n/ui.ts` |
| A recipe | `src/content/recipes/<name>.yaml` (template: `docs/templates/recipe-template.yaml`) |
| Recipe collections | `src/data/collections.json` |
| Sweet illustrations | `public/sweets/` |
| Recipe photos | `public/recipes/` |
| Colours, spacing, type | `src/styles/tokens.css` |
| Voting API | `worker/src/index.ts`; settings in `worker/wrangler.jsonc`; tables in `worker/migrations/` |

After a change to `src/data/awards.json` on the live site, publish both parts: push the site **and**
redeploy the Worker (`npx wrangler deploy --config worker/wrangler.jsonc`). See `docs/CONTENT_GUIDE.md`.

## How votes and privacy work

- The voting page sends one request to the Worker: the chosen sweets plus any comments. It moves to
  the results only after the Worker confirms the vote was saved; otherwise it shows **Try again** and
  keeps everything typed. A retry can never count a vote twice.
- The public results route returns **totals only**. No route returns comments. Comments are read only
  with `npm run export:comments`, which needs the owner's Cloudflare login.
- No names or IP addresses are stored. For the rate limit (30 votes an hour per network), the Worker
  keeps a scrambled code of the address that changes every day.
- The only secret (`IP_HASH_SALT`) lives in Cloudflare, set with `wrangler secret put`. Nothing secret
  is in this repository; `private/`, `.wrangler/`, `.dev.vars` and `.env` files are git-ignored.
