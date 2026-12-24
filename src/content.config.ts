// Recipe file schema. A recipe file that breaks these rules fails the build
// with a message naming the file and field.
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/** Text in both languages. Both are required. */
const text = z.object({ en: z.string().min(1), hy: z.string().min(1) });

const recipes = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/recipes' }),
  schema: z.object({
    demo: z.boolean().default(false),
    // The written method is not ready yet: the page shows a "Full recipe steps coming soon" note
    // instead of the ingredients and steps. They may be left out, or kept as an unpublished draft:
    // while comingSoon is true they are never shown or included in the site.
    comingSoon: z.boolean().default(false),
    collection: z.string(),
    order: z.number(),
    sweetId: z.string().optional(), // links to a sweet in awards.json (used for the icon)
    title: text,
    description: text,
    photo: z.string().optional(), // file in public/, e.g. "recipes/biscotti.webp"
    photoAlt: text.optional(),
    yield: text.optional(),
    prepMinutes: z.union([z.number(), z.string()]).optional(),
    bakeMinutes: z.union([z.number(), z.string()]).optional(),
    source: z.object({ name: z.string().min(1), url: z.url() }).optional(),
    adaptation: text.optional(),
    // `heading: true` makes an item a small group title (e.g. "For the filling") instead of an ingredient.
    ingredients: z.array(text.extend({ heading: z.boolean().optional() })).default([]),
    steps: z.array(z.object({ title: text.optional(), text })).default([]),
    storage: text.optional(),
    nutrition: z
      .object({
        per: text,
        kcal: z.number().optional(),
        proteinG: z.number().optional(),
        carbsG: z.number().optional(),
        fatG: z.number().optional(),
        sugarG: z.number().optional(),
      })
      .optional(),
    allergens: z.array(z.enum(['nuts', 'peanuts', 'egg', 'milk', 'gluten', 'soy', 'sesame'])).optional(),
  }).superRefine((r, ctx) => {
    if (r.comingSoon) return;
    // A draft marks anything still to be confirmed with [[...]]; such a recipe cannot be published.
    const pending = JSON.stringify(r).match(/\[\[[^\]]*\]\]/);
    if (pending)
      ctx.addIssue({ code: 'custom', message: `still has an unconfirmed value ${pending[0]}: fill it in (or set comingSoon: true)` });
    if (!r.ingredients.some((i) => !i.heading))
      ctx.addIssue({ code: 'custom', path: ['ingredients'], message: 'add at least one ingredient (or set comingSoon: true)' });
    if (r.steps.length === 0)
      ctx.addIssue({ code: 'custom', path: ['steps'], message: 'add at least one step (or set comingSoon: true)' });
  }),
});

export const collections = { recipes };
