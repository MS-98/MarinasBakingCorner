# Deployment, live checks, rollback and QR code

The website and the voting backend are both live. **Voting was opened on 25 December 2026**
(section 3); section 3a closes it. Everything stays on free plans.

---

## 0. Current state (set up December 2026)

| | Address | Database | Voting |
|---|---|---|---|
| Website | https://MS-98.github.io/MarinasBakingCorner/ | | the voting form (once `VOTING_OPEN` = `true`, section 2) |
| Real Worker | `https://mbc-votes.marinas-baking-corner.workers.dev` | `mbc-votes` | **open** |
| Test Worker | `https://mbc-votes-test.marinas-baking-corner.workers.dev` | `mbc-votes-test` | closed (opened only while testing) |

Voting is controlled by **two switches**, and both must be on before guests can vote:

| Switch | Where | Off | On (now) |
|---|---|---|---|
| Worker | `"VOTING_OPEN"` in `worker/wrangler.jsonc`, then `npx wrangler deploy` | every vote refused ("voting closed") | votes accepted |
| Website | GitHub repository variable `VOTING_OPEN` | "Voting isn't open yet", no form | the voting form |

The repository variable `PUBLIC_API_URL` only tells the website where the Worker is. **On its own it
does not open voting.**

The Cloudflare account is on the free plan: **never add a payment method, and never switch to
"Workers Paid".** Each Worker has its own secret `IP_HASH_SALT`; it is already set and never needs
to be typed again.

Commands are run in a terminal in the project folder (VS Code: **Terminal → New Terminal**).
`npx wrangler …` uses the copy of Wrangler already installed in the project. Log in once with
`npx wrangler login` and check the account with `npx wrangler whoami`. `--env ""` means the real
Worker, `--env test` the test one.

---

## 1. Check the real database (any time, writes nothing)

```bash
npm run check:production
```

It ends with, for example, `Voting: CLOSED. Stored: 0 vote(s), 0 answer(s), 0 comment(s).` and checks
that the public totals match the database and that no public address gives away comments. It never
sends a vote that could be stored, so it is safe while voting is open too.

## 2. Website settings on GitHub

The site belongs to the personal GitHub account **MS-98**: https://github.com/MS-98/MarinasBakingCorner.
Never rename the repository or the account, make the repository private, or add a custom domain: the
printed QR codes depend on the address `https://MS-98.github.io/MarinasBakingCorner/`.

Push from `~/MarinasBakingCorner-site`, always through the `github-ms98` SSH shortcut:
```bash
ssh -T git@github-ms98        # must say "Hi MS-98!"
git remote -v                 # must show only git@github-ms98:MS-98/MarinasBakingCorner.git
git push
```
The live site updates a few minutes after each push.

**Repository variables** (github.com, signed in as MS-98: the repository → **Settings → Secrets and
variables → Actions → Variables** tab). They are not secret.

| Name | Value |
|---|---|
| `PUBLIC_API_URL` | `https://mbc-votes.marinas-baking-corner.workers.dev` (no slash at the end) |
| `VOTING_OPEN` | only when opening voting (section 3): `true` |

**After changing a variable,** publish again: **Actions → Deploy to GitHub Pages → Run workflow →
Run workflow** (branch `main`). Do **not** use "Re-run" on a run from before 22 December 2026: those
runs use the old workflow, which showed the form as soon as `PUBLIC_API_URL` existed.

In the run's log, the step **Check the voting setting** says either
`VOTING CLOSED on the website` or `VOTING OPEN on the website`.

## 3. Opening voting

Only when the final eight sweets, their illustrations and the Armenian text are in place and approved.

1. **Content check.** No demo content is left, and everything passes locally:
   ```bash
   grep -rn "demo: true\|\"demo\": true" src/ || echo "No demo content left"
   npm run test:all
   ```
2. **Rehearse on the test Worker** (separate database; real votes are never touched). It must be
   redeployed so it has the final sweets:
   ```bash
   npx wrangler deploy --config worker/wrangler.jsonc --env test --var VOTING_OPEN:true
   npm run test:cloud -- https://mbc-votes-test.marinas-baking-corner.workers.dev
   E2E_API_URL=https://mbc-votes-test.marinas-baking-corner.workers.dev npx playwright test --config playwright.api.config.ts
   npx wrangler deploy --config worker/wrangler.jsonc --env test        # closes the test Worker again
   ```
   Every line must say PASS / passed. `test:cloud` empties the test database before and after;
   the browser test adds a few votes to it, which is harmless.
3. **Real database is empty:** `npm run check:production` → `Voting: CLOSED. Stored: 0 vote(s)…`
4. **Open the Worker:** in `worker/wrangler.jsonc` change `"VOTING_OPEN": "false"` to `"true"`, then
   ```bash
   npx wrangler deploy --config worker/wrangler.jsonc --env ""
   npm run check:production       # must now say Voting: OPEN
   ```
   This also gives the Worker the final sweets. Commit and push the changed file.
5. **Open the website:** add the repository variable `VOTING_OPEN` = `true` (section 2), then
   **Run workflow**. The log must say `VOTING OPEN on the website`.
6. Do the live-site test (section 4), including deleting the test votes, **before** giving out any
   QR code.

## 3a. Closing voting (after the event, or quickly in an emergency)

1. In `worker/wrangler.jsonc` set `"VOTING_OPEN": "false"`, then
   ```bash
   npx wrangler deploy --config worker/wrangler.jsonc --env ""
   npm run check:production       # must say Voting: CLOSED
   ```
   From that moment every new vote is refused, and guests see "Voting has closed". Results stay
   visible. Commit and push the file.
2. Leave the website's `VOTING_OPEN` variable as it is, so guests can still see the results.
   (Removing it brings back "Voting isn't open yet" on the voting and results pages.)
3. Then export and back up (section 6).

## 4. Live-site test checklist (before giving guests the QR codes)

- [ ] In the **Actions** log, the step "Check the voting setting" shows
      `Voting API: https://mbc-votes.marinas-baking-corner.workers.dev` and `VOTING OPEN on the website`.

Use a test QR code (section 5, printed on ordinary paper or shown on a screen) with **an iPhone in
Safari** and **an Android phone in Chrome**:

- [ ] The QR code opens the language choice; choosing a language opens the homepage.
- [ ] Scanning again opens the remembered language directly.
- [ ] Recipe Book: list, search, one recipe in each language, previous/next.
- [ ] Open a recipe link directly, then refresh it: the page loads (no GitHub 404).
- [ ] Awards: tick some answers, type a comment, switch language: everything is still filled in.
- [ ] Send one test vote: the results page opens and shows **1 person has voted**.
- [ ] Results look right in both languages; no comment text appears anywhere.
- [ ] Turn on airplane mode, try to send: a friendly "could not be sent" message and **Try again**.
- [ ] Privacy check from a computer:
      ```bash
      curl -s https://mbc-votes.marinas-baking-corner.workers.dev/api/results      # totals only
      curl -s -o /dev/null -w "%{http_code}\n" https://mbc-votes.marinas-baking-corner.workers.dev/api/feedback  # 404
      ```
- [ ] Export works: `npm run export:comments` creates `private/comments-….csv` with your test
      comment; open it in Excel/Numbers and check the Armenian letters.
- [ ] **Delete the test votes** so the real count starts at zero:
      ```bash
      npx wrangler d1 execute mbc-votes --remote --env "" --config worker/wrangler.jsonc --command "DELETE FROM feedback; DELETE FROM choices; DELETE FROM submissions;"
      ```
      Then `npm run check:production` must say `Stored: 0 vote(s)`. On the test phones, clear the site's data (or use a
      private window) so they see the locked results page like any new guest.

## 5. Printing the QR code

The address is permanent, so the codes can be printed before voting opens. Don't hand them out
until section 4 has passed.

1. Use exactly `https://MS-98.github.io/MarinasBakingCorner/` (the capital letters after `.io/` matter).
2. The finished files are kept in `~/Downloads/`. Avoid "dynamic QR" services that redirect through their
   own servers or expire.
3. Print it at least **3 × 3 cm**, dark on a light background, with a white margin around it.
4. Scan the printed copy with two different phones before printing the whole batch.

## 6. During and after the event

- **Read comments**: `npm run export:comments` (logged in with `npx wrangler login`). The file goes
  to `private/`, which is never uploaded. Open it with Excel/Numbers/LibreOffice.
- **Full backup** (votes and comments): `npm run backup:db` → `private/votes-backup-<date>.sql`.
  Do this before deleting anything, and keep the file private.
- **Close voting**: section 3a.
- **Optional clean-up**: after exporting, delete the comments from the live database:
  ```bash
  npx wrangler d1 execute mbc-votes --remote --env "" --config worker/wrangler.jsonc --command "DELETE FROM feedback;"
  ```
- **Remove the test Worker** once it is no longer needed (after the final acceptance test):
  `npx wrangler delete --config worker/wrangler.jsonc --env test`, then `npx wrangler d1 delete mbc-votes-test`.
- **Changed `src/data/awards.json`?** Push the site *and* run
  `npx wrangler deploy --config worker/wrangler.jsonc --env ""`, so both use the same sweets and questions.
  `npm run check:production` confirms both use the same event.
- **Free-plan limits** (100,000 Worker requests a day; D1 5 million rows read / 100,000 written a
  day) are far above what a family vote needs. If a limit were ever reached, requests fail for the
  rest of the day; nothing is charged.

## 7. Rollback and recovery

| Problem | What to do |
|---|---|
| A website change broke a page | `git revert <commit>` then `git push`. Or in **Actions**, open the last good "Deploy to GitHub Pages" run (from 22 December 2026 or later) and choose **Re-run all jobs**. |
| A Worker change broke voting | `npx wrangler deployments list --config worker/wrangler.jsonc --env ""`, then `npx wrangler rollback --config worker/wrangler.jsonc --env ""` (goes back to the previous version). |
| Votes were deleted or damaged by mistake | D1 keeps 7 days of history on the free plan: `npx wrangler d1 time-travel restore mbc-votes --timestamp 2027-01-02T18:00:00Z --env "" --config worker/wrangler.jsonc` (a time before the mistake, in UTC). Older than 7 days: the `private/votes-backup-<date>.sql` file can be loaded into a new, empty database with `npx wrangler d1 execute <new-db> --remote --file …` (ask for help: the Worker config then needs the new database id). |
| Spam votes | Close voting (section 3a), export and back up, then remove the bad rows with help, using the times in the export. |
| Need to stop everything quickly | Close voting (section 3a). The website and results keep working. |
