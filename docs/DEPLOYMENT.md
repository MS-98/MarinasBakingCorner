# Deployment, live checks, rollback and QR code

The website is published first, with "Voting isn't open yet" on the voting page (section 2). The
voting backend (section 1) is connected later. Everything stays on free plans: **never add a payment
method, and never switch to "Workers Paid".**

Commands are run in a terminal in the project folder (VS Code: **Terminal → New Terminal**).
`npx wrangler …` uses the copy of Wrangler already installed in the project.

---

## 0. Before opening voting

- [ ] A free **Cloudflare** account (cloudflare.com, "Sign up"). No card is needed for Workers Free.
- [ ] Final sweets and approved Armenian text in place (see `docs/CONTENT_GUIDE.md`). Check with:
      ```bash
      grep -rn "demo: true\|\"demo\": true" src/ || echo "No demo content left"
      ```
- [ ] Everything passes locally:
      ```bash
      npm run test:all
      ```

---

## 1. Voting backend (Cloudflare Worker + D1)

1. **Log in** (opens the browser):
   ```bash
   npx wrangler login
   npx wrangler whoami          # shows the account you are logged in to
   ```
2. **Create the database**:
   ```bash
   npx wrangler d1 create mbc-votes
   ```
   It prints a `database_id` (a long code). If it offers to add the binding to the config, answer **no**.
   Copy the id into `worker/wrangler.jsonc`, replacing `00000000-0000-0000-0000-000000000000`.
3. **Set the website address** in `worker/wrangler.jsonc`: replace
   `https://YOUR-GITHUB-USERNAME.github.io` with `https://ms-98.github.io` (nothing after it).
4. **Create the tables** in the live database:
   ```bash
   npx wrangler d1 migrations apply mbc-votes --remote --config worker/wrangler.jsonc
   ```
5. **Publish the Worker**:
   ```bash
   npx wrangler deploy --config worker/wrangler.jsonc
   ```
   The first time, Cloudflare may ask you to choose a free `workers.dev` subdomain. The command ends
   by printing the Worker's address, e.g. `https://mbc-votes.<subdomain>.workers.dev`. Write it down.
6. **Set the one secret** (a random value used to anonymise IP addresses for the rate limit):
   ```bash
   node -e "console.log(crypto.randomUUID() + crypto.randomUUID())"     # prints a random value
   npx wrangler secret put IP_HASH_SALT --config worker/wrangler.jsonc  # paste it when asked
   ```
   Don't save the value anywhere else; it never needs to be typed again. Until this step is done,
   the Worker safely refuses votes.
7. **Check it** in the browser: open `https://mbc-votes.<subdomain>.workers.dev/api/results`.
   You should see `"totalRespondents":0`.
8. Commit the two changed lines in `worker/wrangler.jsonc` (database id and website address). They
   are not secret.

## 2. Website (GitHub Pages)

The site belongs to the personal GitHub account **MS-98**: https://github.com/MS-98/MarinasBakingCorner.
Never rename the repository or the account, make the repository private, or add a custom domain: the
printed QR codes depend on the address `https://MS-98.github.io/MarinasBakingCorner/`.

**First publication**
1. On github.com, signed in as **MS-98**, create an empty **public** repository `MarinasBakingCorner`
   (no README, licence or .gitignore).
2. Push from `~/MarinasBakingCorner-site`, always through the `github-ms98` SSH shortcut:
   ```bash
   ssh -T git@github-ms98        # must say "Hi MS-98!"
   git remote -v                 # must show only git@github-ms98:MS-98/MarinasBakingCorner.git
   git push -u origin main
   ```
3. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**. If the first
   run in the **Actions** tab failed because this was not set yet, choose **Re-run all jobs**.

**Later updates:** commit, then `git push`. The live site updates in a few minutes.

**Opening voting** (after section 1):
1. **Settings → Secrets and variables → Actions → Variables tab → New repository variable**: name
   `PUBLIC_API_URL`, value the Worker address from step 1.5 (`https://…workers.dev`, no trailing slash).
2. **Actions** tab → latest "Deploy to GitHub Pages" → **Re-run all jobs**. The voting form now replaces
   the "Voting isn't open yet" message. The demo voting is never published.

## 3. Live-site test checklist (before giving guests the QR codes)

- [ ] In the **Actions** log, the step "Check the voting setting" shows
      `Voting API: https://mbc-votes.…workers.dev`.

Use a test QR code (section 4, printed on ordinary paper or shown on a screen) with **an iPhone in
Safari** and **an Android phone in Chrome**:

- [ ] The QR code opens the language choice; choosing a language opens the homepage.
- [ ] Scanning again opens the remembered language directly.
- [ ] Recipe Treasury: list, search, one recipe in each language, previous/next.
- [ ] Open a recipe link directly, then refresh it: the page loads (no GitHub 404).
- [ ] Awards: tick some answers, type a comment, switch language: everything is still filled in.
- [ ] Send one test vote: the results page opens and shows **1 person has voted**.
- [ ] Results look right in both languages; no comment text appears anywhere.
- [ ] Turn on airplane mode, try to send: a friendly "could not be sent" message and **Try again**.
- [ ] Privacy check from a computer:
      ```bash
      curl -s https://mbc-votes.<subdomain>.workers.dev/api/results      # totals only
      curl -s -o /dev/null -w "%{http_code}\n" https://mbc-votes.<subdomain>.workers.dev/api/feedback  # 404
      ```
- [ ] Export works: `npm run export:comments` creates `private/comments-….csv` with your test
      comment; open it in Excel/Numbers and check the Armenian letters.
- [ ] **Delete the test votes** so the real count starts at zero:
      ```bash
      npx wrangler d1 execute mbc-votes --remote --config worker/wrangler.jsonc --command "DELETE FROM feedback; DELETE FROM choices; DELETE FROM submissions;"
      ```
      Then check `/api/results` shows 0 again. On the test phones, clear the site's data (or use a
      private window) so they see the locked results page like any new guest.

## 4. Printing the QR code

The address is permanent, so the codes can be printed before voting opens. Don't hand them out
until section 3 has passed.

1. Use exactly `https://MS-98.github.io/MarinasBakingCorner/` (the capital letters after `.io/` matter).
2. The finished files are kept in `~/Downloads/`. Avoid "dynamic QR" services that redirect through their
   own servers or expire.
3. Print it at least **3 × 3 cm**, dark on a light background, with a white margin around it.
4. Scan the printed copy with two different phones before printing the whole batch.

## 5. During and after the event

- **Read comments**: `npm run export:comments` (logged in with `npx wrangler login`). The file goes
  to `private/`, which is never uploaded. Open it with Excel/Numbers/LibreOffice.
- **Full backup** (votes and comments): `npm run backup:db` → `private/votes-backup-<date>.sql`.
  Do this before deleting anything, and keep the file private.
- **Close voting**: in `worker/wrangler.jsonc` set `"VOTING_OPEN": "false"`, then
  `npx wrangler deploy --config worker/wrangler.jsonc`. Results stay visible; new votes get a polite
  "Voting has closed" message.
- **Optional clean-up**: after exporting, delete the comments from the live database:
  ```bash
  npx wrangler d1 execute mbc-votes --remote --config worker/wrangler.jsonc --command "DELETE FROM feedback;"
  ```
- **Changed `src/data/awards.json`?** Push the site *and* run
  `npx wrangler deploy --config worker/wrangler.jsonc`, so both use the same sweets and questions.
- **Free-plan limits** (100,000 Worker requests a day; D1 5 million rows read / 100,000 written a
  day) are far above what a family vote needs. If a limit were ever reached, requests fail for the
  rest of the day; nothing is charged.

## 6. Rollback and recovery

| Problem | What to do |
|---|---|
| A website change broke a page | `git revert <commit>` then `git push`. Or in **Actions**, open the last good "Deploy to GitHub Pages" run and choose **Re-run all jobs**. |
| A Worker change broke voting | `npx wrangler deployments list --config worker/wrangler.jsonc`, then `npx wrangler rollback --config worker/wrangler.jsonc` (goes back to the previous version). |
| Votes were deleted or damaged by mistake | D1 keeps 7 days of history on the free plan: `npx wrangler d1 time-travel restore mbc-votes --timestamp 2027-01-02T18:00:00Z --config worker/wrangler.jsonc` (a time before the mistake, in UTC). Older than 7 days: the `private/votes-backup-<date>.sql` file can be loaded into a new, empty database with `npx wrangler d1 execute <new-db> --remote --file …` (ask for help: the Worker config then needs the new database id). |
| Spam votes | Close voting (section 5), export and back up, then remove the bad rows with help, using the times in the export. |
| Need to stop everything quickly | Close voting (section 5). The website and results keep working. |
