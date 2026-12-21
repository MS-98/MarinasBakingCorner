// Recipe helpers: sorting, collection names, display formatting.
import { getCollection, type CollectionEntry } from 'astro:content';
import collectionsRaw from './collections.json';
import { sweetById } from './awards';
import { ui, fill, type Lang } from '../i18n/ui';
import { asset } from '../i18n/paths';

export type Recipe = CollectionEntry<'recipes'>;

const collections = collectionsRaw as Record<string, { order: number; name: Record<Lang, string> }>;

export function collectionName(id: string, lang: Lang): string {
  return collections[id]?.name[lang] ?? id;
}

/** All recipes, ordered by collection then by their `order` field. */
export async function getSortedRecipes(): Promise<Recipe[]> {
  const all = await getCollection('recipes');
  const collOrder = (id: string) => collections[id]?.order ?? 999;
  return all.sort(
    (a, b) =>
      collOrder(a.data.collection) - collOrder(b.data.collection) ||
      a.data.order - b.data.order ||
      a.id.localeCompare(b.id),
  );
}

/** Recipes grouped by collection, in display order. */
export function groupByCollection(recipes: Recipe[]): { id: string; recipes: Recipe[] }[] {
  const groups = new Map<string, Recipe[]>();
  for (const r of recipes) {
    if (!groups.has(r.data.collection)) groups.set(r.data.collection, []);
    groups.get(r.data.collection)!.push(r);
  }
  return [...groups].map(([id, list]) => ({ id, recipes: list }));
}

/** Photo if there is one, otherwise the sweet's illustration. */
export function recipeImage(r: Recipe, lang: Lang): { src: string; alt: string; isPhoto: boolean } | null {
  if (r.data.photo) {
    return { src: asset(r.data.photo), alt: r.data.photoAlt?.[lang] ?? r.data.title[lang], isPhoto: true };
  }
  const sweet = r.data.sweetId ? sweetById.get(r.data.sweetId) : undefined;
  return sweet ? { src: asset(sweet.icon), alt: '', isPhoto: false } : null;
}

/** "15" → "15 min"; "10–12" → "10–12 min"; other text (e.g. "—") is shown as written. */
export function formatMinutes(value: number | string | undefined, lang: Lang): string | undefined {
  if (value === undefined) return undefined;
  const text = String(value).trim();
  return /^\d[\d\s–-]*$/.test(text) ? fill(ui[lang].minutes, { n: text }) : text;
}
