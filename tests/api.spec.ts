// End-to-end checks against the REAL local Worker + D1 (see playwright.api.config.ts).
// Run with: npm run test:e2e
// The tests share one fresh database and run in order, so the vote totals build up step by step.
import { test, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const B = '/MarinasBakingCorner/';
// E2E_API_URL: the separate Cloudflare TEST Worker (see worker/cloud-test.mjs). Default: the local one.
const API = process.env.E2E_API_URL ?? 'http://localhost:8787';
const SECRET = 'E2E-PRIVATE-COMMENT-91c2';

test.describe.configure({ mode: 'serial' });

async function fresh(page: Page) {
  await page.goto(`${B}en/`);
  await page.evaluate(() => localStorage.clear());
}

async function apiResults(page: Page) {
  return (await page.request.get(`${API}/api/results`)).json();
}

test('the built site is pointed at the local Worker, and its security policy allows it', async ({ page }) => {
  await page.goto(`${B}en/awards/`);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain(`connect-src 'self' ${API}`);
});

test('results stay locked until this device has voted', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}hy/results/`);
  await expect(page.locator('#results-locked')).toBeVisible();
  await expect(page.locator('#results-view')).toBeHidden();
});

test('an empty vote is saved; results show 1 voter and "No votes yet" everywhere', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}en/awards/`);
  await page.getByRole('button', { name: 'Submit votes & view results' }).click();
  await expect(page).toHaveURL(`${B}en/results/`);
  await expect(page.locator('#results-total')).toHaveText('1 person has voted');
  await expect(page.locator('#results-sample')).toBeHidden();
  await expect(page.locator('.result-block .result-empty')).toHaveCount(3);
  expect((await apiResults(page)).totalRespondents).toBe(1);
});

test('a full vote survives a language switch and is counted correctly', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-favorite label', { hasText: 'Linzers' }).click();
  await page.locator('#q-again label', { hasText: 'Biscotti' }).click();
  await page.locator('#q-again label', { hasText: 'Linzers' }).click();
  await page.locator('#comment-linzer').fill(`Lovely jam! ${SECRET}`);

  await page.getByRole('link', { name: 'Հայերեն' }).click();
  await expect(page).toHaveURL(`${B}hy/awards/`);
  await expect(page.locator('#q-favorite input[value="linzer"]')).toBeChecked();
  await expect(page.locator('#comment-linzer')).toHaveValue(`Lovely jam! ${SECRET}`);
  await page.locator('#comment-general').fill(`Շնորհակալություն ${SECRET}`);

  await page.locator('#vote-submit').click();
  await expect(page).toHaveURL(`${B}hy/results/`);
  await expect(page.locator('#results-total')).toHaveText('Քվեարկել է 2 մարդ');
  await expect(page.locator('#results-thanks')).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);

  // Favorite: 1 of the 2 voters answered; Linzers has 1 of 1 = 100%.
  const favorite = page.locator('.result-block').first();
  await expect(favorite.locator('.result-winner')).toContainText('Լինցեր');
  await expect(favorite.locator('.bar').first().locator('.bar__figure')).toHaveText('1-ից 1 · 100%');

  const r = await apiResults(page);
  expect(r.totalRespondents).toBe(2);
  expect(r.questions.favorite).toMatchObject({ answered: 1, counts: { linzer: 1 } });
  expect(r.questions.again).toMatchObject({ answered: 1, counts: { linzer: 1, biscotti: 1 } });
  expect(JSON.stringify(r)).not.toContain(SECRET);

  // The draft was cleared after success.
  await page.goto(`${B}en/awards/`);
  await expect(page.locator('#q-favorite input:checked')).toHaveCount(0);
  await expect(page.locator('#comment-linzer')).toHaveValue('');
});

test('a tie at the top is shown as "Tied: A and B"; multiple-choice percentages use people who answered', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-favorite label', { hasText: 'Biscotti' }).click();
  await page.locator('#q-again label', { hasText: 'Biscotti' }).click();
  await page.locator('#vote-submit').click();
  await expect(page).toHaveURL(`${B}en/results/`);
  await expect(page.locator('#results-total')).toHaveText('3 people have voted');

  const [favorite, again] = [page.locator('.result-block').nth(0), page.locator('.result-block').nth(1)];
  await expect(favorite.locator('.result-winner')).toHaveText('Tied: Linzers and Biscotti');
  await expect(favorite.locator('.result-note')).toHaveText(/^2 of 3 people answered this question/);
  // 2 people answered "again": Biscotti chosen by both (100%), Linzers by one (50%).
  await expect(again.locator('.bar').nth(0).locator('.bar__figure')).toHaveText('2 of 2 · 100%');
  await expect(again.locator('.bar').nth(1).locator('.bar__figure')).toHaveText('1 of 2 · 50%');
});

test('when sending fails, nothing is lost; Try again sends it once', async ({ page }) => {
  await fresh(page);
  const before = (await apiResults(page)).totalRespondents;
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-least label', { hasText: 'Marshmallows' }).click();
  await page.locator('#comment-marshmallows').fill(`Too sweet ${SECRET}`);

  // 1) The network is down: the request never reaches the server.
  await page.route(`${API}/api/votes`, (route) => route.abort('internetdisconnected'));
  await page.locator('#vote-submit').click();
  await expect(page.locator('#vote-error')).toBeVisible();
  await expect(page.locator('#vote-error')).toContainText('could not be sent');
  await expect(page.locator('#vote-submit')).toHaveText(/Try again/);
  await expect(page.locator('#q-least input[value="marshmallows"]')).toBeChecked();
  await expect(page.locator('#comment-marshmallows')).toHaveValue(`Too sweet ${SECRET}`);
  await expect(page).toHaveURL(/awards/);

  // 2) The vote reaches the server, but the reply is lost on the way back.
  await page.unroute(`${API}/api/votes`);
  await page.route(`${API}/api/votes`, async (route) => {
    await route.fetch();
    await route.abort('connectionreset');
  });
  await page.locator('#vote-submit').click();
  await expect(page.locator('#vote-error')).toBeVisible();
  expect((await apiResults(page)).totalRespondents).toBe(before + 1);

  // 3) Try again succeeds, and the same vote is not counted a second time.
  await page.unroute(`${API}/api/votes`);
  await page.locator('#vote-submit').click();
  await expect(page).toHaveURL(`${B}en/results/`);
  expect((await apiResults(page)).totalRespondents).toBe(before + 1);
});

test('reloading while "Sending…" and sending again reuses the same submission id', async ({ page }) => {
  await fresh(page);
  const before = (await apiResults(page)).totalRespondents;
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-favorite label', { hasText: 'Florentines' }).click();
  // Hold the request; the guest reloads the page while it is still on its way.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let firstId = '';
  await page.route(`${API}/api/votes`, async (route) => {
    firstId = JSON.parse(route.request().postData()!).id;
    await held;
    await route.fetch().catch(() => {}); // it still reaches the server…
    await route.abort().catch(() => {}); // …but the page that sent it is gone
  });
  await page.locator('#vote-submit').click();
  await expect.poll(() => firstId).not.toBe('');
  await page.reload();
  release();
  await expect.poll(async () => (await apiResults(page)).totalRespondents).toBe(before + 1);
  await page.unroute(`${API}/api/votes`);

  // The reloaded form still has the answer, and sending it again does not add a second vote.
  await expect(page.locator('#q-favorite input[value="florentines"]')).toBeChecked();
  const sent = page.waitForRequest(`${API}/api/votes`);
  await page.locator('#vote-submit').click();
  expect(JSON.parse((await sent).postData()!).id).toBe(firstId);
  await expect(page).toHaveURL(`${B}en/results/`);
  expect((await apiResults(page)).totalRespondents).toBe(before + 1);
});

test('pressing Back after voting shows an empty form, so the vote is not sent twice by accident', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-favorite label', { hasText: 'Gingerbread' }).click();
  await page.locator('#comment-gingerbread').fill('Back button test');
  await page.locator('#vote-submit').click();
  await expect(page).toHaveURL(`${B}en/results/`);
  await page.goBack();
  await expect(page).toHaveURL(`${B}en/awards/`);
  await expect(page.locator('#vote-form input:checked')).toHaveCount(0);
  await expect(page.locator('#comment-gingerbread')).toHaveValue('');
  await expect(page.locator('#already-voted')).toBeVisible();
  await expect(page.locator('#vote-submit')).toHaveText(/Submit votes/);
});

test('a server error is not blamed on the guest\'s internet connection', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}en/awards/`);
  await page.route(`${API}/api/votes`, (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' }),
  );
  await page.locator('#vote-submit').click();
  await expect(page.locator('#vote-error')).toContainText('a problem on the website, not with your phone');
  await expect(page.locator('#vote-error')).not.toContainText('internet connection');
});

test('podium: a group of tied sweets is shown whole or not at all; the multi-choice note is accurate', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => localStorage.setItem('mbc.voted.nor-tari-2027', '1'));
  const counts = (pairs: [string, number][]) => Object.fromEntries(pairs);
  await page.route(`${API}/api/results`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        eventId: 'nor-tari-2027',
        totalRespondents: 9,
        questions: {
          // 3, then three sweets tied on 2: the tied group would not fit on a 3-place podium.
          favorite: { answered: 9, counts: counts([['pistachio-amaretti', 3], ['linzer', 2], ['checkerboard', 2], ['florentines', 2]]) },
          again: { answered: 2, counts: counts([['linzer', 1], ['biscotti', 1]]) },
          least: { answered: 0, counts: {} },
        },
      }),
    }),
  );
  await page.goto(`${B}en/results/`);
  const favorite = page.locator('.result-block').nth(0);
  await expect(favorite.locator('.podium__item')).toHaveCount(1);
  await expect(favorite.locator('.podium__name')).toHaveText('Pistachio Amaretti');
  await expect(favorite.locator('.bar')).toHaveCount(8);
  await expect(page.locator('.result-block').nth(1).locator('.result-note')).toContainText('can add up to more than 100%');
});

test('voting-closed and too-many-votes replies show their own clear messages', async ({ page }) => {
  await fresh(page);
  await page.goto(`${B}en/awards/`);
  await page.route(`${API}/api/votes`, (route) =>
    route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"rate_limited"}' }),
  );
  await page.locator('#vote-submit').click();
  await expect(page.locator('#vote-error')).toContainText('Many votes were just sent');
  await page.unroute(`${API}/api/votes`);
  await page.route(`${API}/api/votes`, (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"voting_closed"}' }),
  );
  await page.locator('#vote-submit').click();
  await expect(page.locator('#vote-error')).toContainText('Voting has closed');
  await expect(page).toHaveURL(/awards/);
});

test('if results cannot be loaded, a friendly message appears', async ({ page }) => {
  await fresh(page);
  await page.evaluate(() => localStorage.setItem('mbc.voted.nor-tari-2027', '1'));
  await page.route(`${API}/api/results`, (route) => route.abort('internetdisconnected'));
  await page.goto(`${B}en/results/`);
  await expect(page.locator('#results-status')).toHaveText('The results could not be loaded. Please try again in a moment.');
});

test('private comments appear in no file of the built site', async () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk('dist');
  expect(files.length).toBeGreaterThan(20);
  for (const f of files) expect(readFileSync(f).includes(SECRET), f).toBe(false);
});
