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
    ingredients: z.array(text).min(1),
    steps: z.array(z.object({ title: text.optional(), text })).min(1),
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
  }),
});

export const collections = { recipes };
