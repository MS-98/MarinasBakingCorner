# Content guide: sweets, recipes, translations

How to replace the demo content with the real sweets and tested recipes, and how to keep the site
up to date afterwards. No programming is needed: every change is an edit to a text file.

**After every change:** run `npm run dev` and look at the page, then `npm run build`. The build stops
with a clear message (file name and field) if something is missing or misspelled.

The site shows a **"Demo" banner** at the top while *any* sweet or recipe still has `demo: true`.
When the banner is gone, all placeholder content has been replaced.

---

## 1. The eight sweets (voting choices, gift box, results)

File: `src/data/awards.json`, list `sweets`.

> **Important once the site is live:** the voting Worker reads its own copy of `awards.json`. After
> any change to this file (sweets, questions or `eventId`), publish **both** parts:
> push the site (`git push`) **and** run `npx wrangler deploy --config worker/wrangler.jsonc`.
> Otherwise votes for a new sweet or question are refused.

Each sweet looks like this:

```json
{
  "id": "pistachio-amaretti",
  "demo": true,
  "icon": "sweets/pistachio-amaretti.svg",
  "name": { "en": "Pistachio Amaretti", "hy": "Պիստակով ամարետի" }
}
```

- **`id`**: a short internal name (lowercase letters, digits, hyphens). Votes are stored under it.
  - Before launch you may change ids freely.
  - **After the first real vote, never change or reuse an id.** You can still rename the sweet
    (`name`), change its icon or move it in the list.
- **`name`**: what guests see, in both languages.
- **`icon`**: the illustration file in `public/` (see section 2).
- **`demo`**: delete the line (or set `false`) when the sweet is final.
- **Order**: sweets appear in this order in the questions, the gift box (first eight, four per row)
  and the "Share your thoughts" list.
- There can be fewer or more than eight sweets; the gift box shows the first eight.

### The three questions
Same file, list `questions`. Each has a title, a hint and a results title in both languages.
- To **remove a question** (for example the "liked the least" one), delete its whole `{ … }` block.
  The form, the API checks and the results adjust automatically.
- Don't change a question's `id` after voting has started.
- `type` is `"single"` (one choice) or `"multi"` (as many as they like).

### A new year's vote
Change `eventId` (e.g. `"nor-tari-2028"`), then push the site and redeploy the Worker. Results start
from zero; old votes stay in the database under the old event. To export an earlier event's
comments: `npm run export:comments -- --event nor-tari-2027`.

---

## 2. Replacing the eight sweet illustrations

The current illustrations (`public/sweets/<sweet id>.svg`) were drawn from Marina's own cookie photos. They are
made by a small script kept with the photos in the git-ignored `private/` folder
(`private/icon-sources/make_icons.py`, `private/photos/PHOTO-MAP.txt`), so they can be redrawn the same way.

1. Prepare square images with a **transparent background**: SVG (best), or PNG/WebP at
   512 × 512 px. Keep each file under about 60 KB. The sweet should fill most of the square, with
   a little space around it.
2. Put them in `public/sweets/`, e.g. `public/sweets/pistachio-amaretti.svg`.
3. In `src/data/awards.json`, point the sweet's `icon` at the new file:
   `"icon": "sweets/pistachio-amaretti.svg"` (no leading slash).
4. Delete old placeholder files you no longer use.

The same illustration is used everywhere: gift box, voting tiles, comment rows, results and (when a
recipe has no photo) the recipe page. The layout never changes when you swap a picture.

---

## 3. Entering a tested recipe

1. Copy `docs/templates/recipe-template.yaml` to `src/content/recipes/<slug>.yaml`.
   The file name is the web address (`/en/recipes/<slug>/`), so pick it carefully: lowercase,
   hyphens, no spaces. The eight demo recipe files already exist; you can simply edit those.
2. Fill in both languages. The template explains every field.
3. Remove `demo: true`.
4. `npm run dev`, then open the recipe in both languages and on a narrow window.

**Required:** `collection`, `order`, `title`, `description`, `ingredients`, `steps`.

**Method not written yet?** Add `comingSoon: true` and leave out `ingredients` and `steps`. The page shows
"Full recipe steps coming soon." (in both languages) in their place, and the recipe list marks the card
"Coming soon". When the method is ready, add `ingredients` and `steps` and delete the `comingSoon` line.

**Keeping a draft?** While `comingSoon: true` is set, `ingredients` and `steps` may hold an unpublished draft:
they are not shown on the page and are left out of the recipe search. Mark anything still to be confirmed
with `[[...]]` (for example `[[QUANTITY TO BE CONFIRMED]] butter`): the build refuses to publish a recipe
(without `comingSoon`) that still contains such a marker.

**Ingredient groups:** for a recipe with several parts (a dough and a filling, or three doughs), put a
small title line before each group: `- { heading: true, en: "Filling", hy: "Միջուկ" }`.
**Optional:** everything else. If a field is missing, its section is simply not shown.

### Source attribution (`source`, `adaptation`)
- `source.name` and `source.url` must be the **real** page you used. Open the link yourself before
  saving. Both are required when `source` is present.
- No web page (a family recipe, or a book)? Leave `source` out and mention where it comes from in
  `description` or `adaptation`, e.g. "From my grandmother's notebook".
- `adaptation` describes what *you* changed: quantities, oven time, substitutions. This is what
  separates your tested version from the original.
- The ingredients and steps on the page are **your** tested version, not a copy of the source.

### Photos (optional)
Put a photo in `public/recipes/` (WebP or JPEG, about 1200 px wide, under 250 KB) and add
`photo: recipes/<file>` plus a short `photoAlt` description in both languages.

### Storage advice (`storage`)
Write what you know from your own baking (how long they keep, tin or fridge, freezing). If you
are not sure, leave it out rather than guessing.

### Nutrition estimates (`nutrition`)
*Currently no recipe has a `nutrition` field, so no nutrition panel is shown. Add one only with
calculated numbers.*

The page always labels these as **estimates**. Only include numbers you have calculated:

1. Weigh every ingredient of the final recipe in grams.
2. Look up each ingredient per 100 g in one reliable database, for example the USDA's
   FoodData Central (fdc.nal.usda.gov) or the nutrition label on the package you used.
3. For each value (kcal, protein, carbohydrate, fat, sugar), multiply by grams ÷ 100 and add up
   all ingredients. That is the whole batch.
4. Divide by the number of pieces the batch makes (the `yield`). Round kcal to whole numbers and
   the rest to one decimal place.
5. Enter the results and set `per` to "per cookie" / "per piece".

Any of the five numbers may be left out. Baking loses a little water, so these are approximate;
that is fine for an estimate.

### Allergens
`allergens: [nuts, egg]`. Allowed values: `nuts`, `peanuts`, `egg`, `milk`, `gluten`, `soy`,
`sesame`. They are shown translated under the storage and nutrition cards.

---

## 4. Future recipes and new collections

- A **collection** is a group of recipes (e.g. "Nor Tari 2027", "Everyday cakes"). They are listed in
  `src/data/collections.json`:
  ```json
  {
    "nor-tari-2027": { "order": 1, "name": { "en": "Nor Tari 2027", "hy": "Նոր տարի 2027" } },
    "everyday": { "order": 2, "name": { "en": "Everyday baking", "hy": "Ամենօրյա թխվածքներ" } }
  }
  ```
- In a recipe, `collection: everyday` puts it in that group; `order` sets its place within it.
- A recipe doesn't need a `sweetId`. Without a photo or sweet it simply shows no picture.
- The recipe list, search, "Recipe 3 of 8" and previous/next update automatically.

---

## 5. Editing translations and interface text

| Text | File |
|---|---|
| Buttons, headings, messages, footer | `src/i18n/ui.ts` (an `en` block, then an `hy` block with the same keys) |
| Sweet names, questions, hints, results titles | `src/data/awards.json` |
| Recipe text | `src/content/recipes/<slug>.yaml` |
| Collection names | `src/data/collections.json` |

- Edit only the text between the quotes. Keep any `{n}`, `{m}`, `{count}` or `{total}`: they are
  replaced by numbers.
- If an English key has no Armenian partner (or the other way round), `npm run build` stops and names it.
- **All Armenian interface text is a draft for Marina's approval.** Three messages were added during
  Stage 2 and also need checking: `votingClosed`, `rateLimited` and `submitErrorServer` in
  `src/i18n/ui.ts`. The wording of `multiNote` was corrected ("can add up to more than 100%").
  The homepage greeting `homeGreeting` is "Happy New Year!" / «Շնորհավոր Նոր Տարի!» (Armenian chosen by Marina).
- Added with the real content (also drafts to check): `recipeComingSoon`, `recipeComingSoonText` and
  `recipeComingSoonTag` in `src/i18n/ui.ts`, plus all recipe text and the sweet names in `awards.json`.
- Use polite forms of address (no informal "you").

---

## 6. Checking your changes

```bash
npm run dev      # live preview at http://localhost:4321/MarinasBakingCorner/
npm run build    # type check + build; stops on any content error
npm test         # browser checks and screenshots (test-results/screenshots/)
```

Some tests in `tests/site.spec.ts` mention the demo sweet and recipe names (for example "Linzers",
"biscotti") and the demo sample numbers. When you replace the demo content, those tests will need the
new names; ask for help or update the names in the test file.
