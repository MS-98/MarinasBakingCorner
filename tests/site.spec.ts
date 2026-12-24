// Small end-to-end checks for the Stage 1 acceptance criteria, plus review screenshots.
// Run with: npm test   (screenshots are saved in test-results/screenshots/)
import { test, expect, type Page } from '@playwright/test';

const B = '/MarinasBakingCorner/';

test('root shows a language choice, then remembers it', async ({ page }) => {
  await page.goto(B);
  await expect(page.getByRole('link', { name: 'Հայերեն' })).toBeVisible();
  await page.getByRole('link', { name: 'Հայերեն' }).click();
  await expect(page).toHaveURL(`${B}hy/`);
  await page.goto(B);
  await expect(page).toHaveURL(`${B}hy/`);
});

test('deep link works under the subpath, and the language switch keeps the page', async ({ page }) => {
  await page.goto(`${B}hy/recipes/biscotti/`);
  await expect(page.locator('h1')).toHaveText('Բիսկոտի');
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Բիսկոտի');
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(`${B}en/recipes/biscotti/`);
  await expect(page.locator('h1')).toHaveText('Biscotti');
});

test('recipe page order: intro, ingredients, steps, then storage and allergens', async ({ page }) => {
  await page.goto(`${B}en/recipes/pistachio-amaretti/`);
  const y = async (sel: string) => (await page.locator(sel).first().boundingBox())!.y;
  const title = await y('h1');
  const ingredients = await y('#ingredients-title');
  const steps = await y('#steps-title');
  const storage = await y('#storage-title');
  const nutrition = await y('#nutrition-title');
  expect(title).toBeLessThan(ingredients);
  expect(ingredients).toBeLessThan(steps);
  expect(steps).toBeLessThan(storage);
  expect(steps).toBeLessThan(nutrition);
  // Light reading area
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(252, 247, 253)');
});

test('optional recipe sections are left out when missing', async ({ page }) => {
  await page.goto(`${B}en/recipes/florentines/`);
  await expect(page.locator('#storage-title')).toHaveCount(0);
  await page.goto(`${B}en/recipes/checkerboard/`);
  await expect(page.locator('.source')).toHaveCount(0);
});

test('the Gingerbread recipe is complete in both languages', async ({ page }) => {
  await page.goto(`${B}en/recipes/gingerbread/`);
  await expect(page.locator('.ingredients li')).toHaveCount(9);
  await expect(page.locator('.ingredients')).toContainText('160 g butter');
  await expect(page.locator('.ingredients')).toContainText('Up to 700 g all-purpose flour');
  await expect(page.locator('.steps li')).toHaveCount(10);
  await expect(page.locator('.steps')).toContainText('You may not need all 700 g.');
  await expect(page.locator('#storage-title')).toHaveCount(1);
  await expect(page.locator('.source a')).toHaveAttribute('href', 'https://www.instagram.com/tv/CIlAYOMIrHo/');
  await page.goto(`${B}hy/recipes/gingerbread/`);
  await expect(page.locator('.ingredients')).toContainText('160 գ կարագ');
  await expect(page.locator('.steps li')).toHaveCount(10);
});

test('the Linzer recipe is complete, credited and marked as our adapted version', async ({ page }) => {
  await page.goto(`${B}en/recipes/linzer/`);
  await expect(page.locator('h1')).toHaveText('Hazelnut Linzer Cookies');
  await expect(page.locator('.ingredients li:not(.ingredients__group)')).toHaveCount(11);
  await expect(page.locator('.steps li')).toHaveCount(13);
  await expect(page.locator('.source a')).toHaveAttribute('href', 'https://www.epicurious.com/recipes/food/views/linzer-cookies-233295');
  await expect(page.getByText(/our adapted New Year version/)).toBeVisible();
  await expect(page.getByText(/24 cookies/)).toHaveCount(0);
  await expect(page.locator('#storage-title')).toHaveCount(1);
  await page.goto(`${B}hy/recipes/linzer/`);
  await expect(page.locator('h1')).toHaveText('Պնդուկով լինցեր');
  await expect(page.locator('.steps li')).toHaveCount(13);
});

test('the Florentine recipe is complete in both languages', async ({ page }) => {
  await page.goto(`${B}en/recipes/florentines/`);
  await expect(page.locator('#coming-soon-title')).toHaveCount(0);
  await expect(page.locator('.ingredients li')).toHaveCount(7);
  await expect(page.locator('.ingredients')).toContainText('150 g sliced almonds');
  await expect(page.locator('.steps li')).toHaveCount(7);
  await expect(page.locator('.steps')).toContainText('Bake at 160 °C for about 25 minutes');
  await expect(page.locator('.source a')).toHaveAttribute('href', 'https://www.tiktok.com/@miyyo_ware/video/7593194157833735432');
  await page.goto(`${B}hy/recipes/florentines/`);
  await expect(page.locator('.ingredients li')).toHaveCount(7);
  await expect(page.locator('.ingredients')).toContainText('150 գ նշի թերթիկներ');
  await expect(page.locator('.steps li')).toHaveCount(7);
});

test('the recipe section is called Recipe Book in both languages', async ({ page }) => {
  for (const [lang, name] of [['en', 'Recipe Book'], ['hy', 'Բաղադրատոմսերի գիրք']]) {
    await page.goto(`${B}${lang}/recipes/`);
    await expect(page.locator('h1')).toHaveText(name);
    await page.goto(`${B}${lang}/`);
    await expect(page.getByText(name).first()).toBeVisible();
  }
});

test('the Armenian homepage greets with Շնորհավոր Նոր Տարի!', async ({ page }) => {
  await page.goto(`${B}hy/`);
  await expect(page.getByText('Շնորհավոր Նոր Տարի!')).toBeVisible();
  await expect(page.getByText('Շնորհավոր Ամանոր')).toHaveCount(0);
});

test('real content only: no demo banner, no placeholder text, no nutrition numbers', async ({ page }) => {
  await page.goto(`${B}en/recipes/`);
  await expect(page.locator('.demo-banner')).toHaveCount(0);
  await expect(page.locator('.card__demo')).toHaveCount(0);
  await expect(page.locator('.card__soon')).toHaveCount(0);
  const links = await page.locator('.cards a').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname));
  expect(links).toHaveLength(8);
  for (const lang of ['en', 'hy']) {
    for (const link of links) {
      const res = await page.goto(link.replace('/en/', `/${lang}/`));
      expect(res?.status(), link).toBe(200);
      await expect(page.locator('.demo-note')).toHaveCount(0);
      await expect(page.locator('dl.nutrition')).toHaveCount(0);
      await expect(page.locator('#coming-soon-title')).toHaveCount(0);
      await expect(page.locator('#ingredients-title')).toHaveCount(1);
      await expect(page.locator('#steps-title')).toHaveCount(1);
      await expect(page.getByText(/placeholder|ժամանակավոր/i)).toHaveCount(0);
      await expect(page.locator('.intro__media img')).toHaveJSProperty('complete', true);
      expect(await page.locator('.intro__media img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await page.setViewportSize({ width: 320, height: 740 });
      await expectNoHorizontalScroll(page, `${lang} ${link}`);
      await page.setViewportSize({ width: 1280, height: 720 });
    }
  }
});

test('the voting page lists the eight final sweets, each with its illustration', async ({ page }) => {
  await page.goto(`${B}en/awards/`);
  const names = await page.locator('#q-favorite .choice__name').allTextContents();
  expect(names).toEqual([
    'Pistachio Amaretti', 'Basler Brunsli', 'Linzers', 'Checkerboard Cookies',
    'Florentines', 'Gingerbread', 'Biscotti', 'Marshmallows',
  ]);
  const imgs = page.locator('#q-favorite .choice img');
  for (const img of await imgs.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect(img).toHaveJSProperty('complete', true);
    expect(await img.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
});

test('recipe search filters the list', async ({ page }) => {
  await page.goto(`${B}en/recipes/`);
  await expect(page.locator('#recipe-count')).toHaveText('8 recipes');
  await page.getByLabel('Search recipes').fill('brunsli');
  await expect(page.locator('#recipe-count')).toHaveText('1 recipe');
  await page.getByLabel('Search recipes').fill('zzzz');
  await expect(page.locator('#recipe-empty')).toBeVisible();
});

test('all questions are optional: an empty vote can be sent', async ({ page }) => {
  await page.goto(`${B}en/awards/`);
  await expect(page.getByText('Required')).toHaveCount(0);
  await expect(page.locator('#q-least legend')).toHaveText('Which sweet did you like the least?');
  await page.getByRole('button', { name: 'Submit votes & view results' }).click();
  await expect(page).toHaveURL(`${B}en/results/`);
  await expect(page.locator('#results-total')).toHaveText('25 people have voted');
  // Percentages use the people who answered each question (22 of the 25 here), not everyone.
  const favorite = page.locator('.result-block').first();
  await expect(favorite.locator('.result-note')).toHaveText(/^22 of 25 people answered this question/);
  await expect(favorite.locator('.bar').first().locator('.bar__figure')).toHaveText('7 of 22 · 32%');
});

test('a single-choice question keeps only one answer; Clear removes it', async ({ page }) => {
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-favorite label', { hasText: 'Linzers' }).click();
  await page.locator('#q-favorite label', { hasText: 'Biscotti' }).click();
  await expect(page.locator('#q-favorite input:checked')).toHaveCount(1);
  await expect(page.locator('#q-favorite input[value="biscotti"]')).toBeChecked();
  await page.locator('#q-favorite [data-clear]').click();
  await expect(page.locator('#q-favorite input:checked')).toHaveCount(0);
});

test('optional questions are not described to screen readers as required', async ({ page }) => {
  for (const lang of ['en', 'hy']) {
    await page.goto(`${B}${lang}/awards/`);
    for (const fieldset of await page.locator('fieldset.question').all()) {
      expect(await fieldset.getAttribute('aria-describedby')).not.toContain('err-');
    }
    await expect(page.locator('.question__error')).toHaveCount(0);
  }
});

test('Armenian question 3 uses the agreed wording', async ({ page }) => {
  await page.goto(`${B}hy/awards/`);
  await expect(page.locator('#q-least legend')).toHaveText('Ո՞ր քաղցրիկն ամենաքիչը դուր եկավ։');
});

test('a half-filled vote survives a language switch, then a full mock vote shows results', async ({ page }) => {
  await page.goto(`${B}en/awards/`);
  await page.locator('#q-favorite label', { hasText: 'Linzers' }).click();
  await page.locator('#q-again label', { hasText: 'Biscotti' }).click();
  await page.locator('#q-again label', { hasText: 'Florentines' }).click();
  await page.locator('#comment-linzer').fill('Lovely jam!');
  await page.locator('#comment-general').fill('Thank you.');

  await page.getByRole('link', { name: 'Հայերեն' }).click();
  await expect(page).toHaveURL(`${B}hy/awards/`);
  await expect(page.locator('#q-favorite input[value="linzer"]')).toBeChecked();
  await expect(page.locator('#q-again input[value="biscotti"]')).toBeChecked();
  await expect(page.locator('#q-again input[value="florentines"]')).toBeChecked();
  await expect(page.locator('#comment-linzer')).toHaveValue('Lovely jam!');
  await expect(page.locator('#comment-general')).toHaveValue('Thank you.');

  await page.locator('#vote-submit').click();
  await expect(page).toHaveURL(`${B}hy/results/`);
  // 24 preview sample respondents + this vote
  await expect(page.locator('#results-total')).toHaveText('Քվեարկել է 25 մարդ');
  await expect(page.locator('#results-thanks')).toBeVisible();
  await expect(page.locator('.result-block')).toHaveCount(3);
  // Private comments never appear on the results page
  await expect(page.getByText('Lovely jam!')).toHaveCount(0);

  // The draft is cleared after success, and the homepage card now points to results
  await page.goto(`${B}en/`);
  await expect(page.locator('#awards-card')).toHaveAttribute('href', `${B}en/results/`);
});

test('results stay locked on a device that has not voted', async ({ page }) => {
  await page.goto(`${B}en/results/`);
  await expect(page.getByRole('heading', { name: 'Vote first to see the results' })).toBeVisible();
  await expect(page.locator('#results-view')).toBeHidden();
});

test('a failed send keeps everything and offers Try again', async ({ page }) => {
  await page.goto(`${B}en/awards/?mockFail`);
  await page.locator('#q-least label', { hasText: 'Biscotti' }).click();
  await page.locator('#vote-submit').click();
  await expect(page.locator('#vote-error')).toBeVisible();
  await expect(page.locator('#vote-submit')).toHaveText(/Try again/);
  await expect(page.locator('#q-least input[value="biscotti"]')).toBeChecked();
  await expect(page).toHaveURL(/awards/);
});

// ---------------------------------------------------------------------------
// Screenshots for visual review at phone and desktop widths
// ---------------------------------------------------------------------------
const pages: [string, string, boolean?][] = [
  ['root', ''],
  ['home-en', 'en/'],
  ['home-hy', 'hy/'],
  ['awards-en', 'en/awards/'],
  ['awards-hy', 'hy/awards/'],
  ['results-en', 'en/results/', true],
  ['results-hy', 'hy/results/', true],
  ['results-locked-en', 'en/results/'],
  ['recipes-en', 'en/recipes/'],
  ['recipes-hy', 'hy/recipes/'],
  ['recipe-en', 'en/recipes/pistachio-amaretti/'],
  ['recipe-hy', 'hy/recipes/pistachio-amaretti/'],
  ['recipe-groups-hy', 'hy/recipes/checkerboard/'],
  ['recipe-gingerbread-en', 'en/recipes/gingerbread/'],
  ['recipe-linzer-hy', 'hy/recipes/linzer/'],
  ['recipe-florentines-hy', 'hy/recipes/florentines/'],
];

for (const width of [320, 375, 1280]) {
  test(`screenshots at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: width < 800 ? 740 : 900 });
    for (const [name, path, voted] of pages) {
      await page.goto(B + 'en/');
      await page.evaluate((v) => {
        localStorage.clear();
        if (v) localStorage.setItem('mbc.voted.nor-tari-2027', new Date().toISOString());
      }, voted ?? false);
      await page.goto(B + path);
      if (voted) await page.locator('.result-block').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalScroll(page, name);
      await page.screenshot({ path: `test-results/screenshots/${width}-${name}.png`, fullPage: true });
    }
  });
}

async function expectNoHorizontalScroll(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect.soft(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
}

test('every page has the M favicon (SVG, PNG fallback, iPhone home-screen icon) and they load', async ({ page, request }) => {
  for (const path of ['', 'en/', 'hy/', 'en/awards/', 'hy/results/', 'en/recipes/', 'hy/recipes/linzer/']) {
    await page.goto(B + path);
    const hrefs = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((ls) => ls.map((l) => (l as HTMLLinkElement).href));
    expect(hrefs.map((h) => h.split('/').pop()), path).toEqual(['favicon-32.png', 'favicon.svg', 'apple-touch-icon.png']);
    for (const h of hrefs) expect((await request.get(h)).status(), h).toBe(200);
  }
});

test('the homepage gift box has no bow', async ({ page }) => {
  await page.goto(`${B}en/`);
  await expect(page.locator('.giftbox')).toBeVisible();
  await expect(page.locator('.giftbox__bow')).toHaveCount(0);
});
