// URL helpers. Every internal link goes through these so the site works
// under a GitHub Pages project subpath such as /MarinasBakingCorner/.
import type { Lang } from './ui';

const rawBase = import.meta.env.BASE_URL;
export const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

/** Path to a page in a language. `path` is language-neutral, e.g. "recipes/biscotti/". */
export function href(lang: Lang, path = ''): string {
  const clean = path.replace(/^\/+/, '');
  const withSlash = clean === '' || clean.endsWith('/') ? clean : `${clean}/`;
  return `${base}${lang}/${withSlash}`;
}

/** Path to a file in /public, e.g. "sweets/placeholder-1.svg". */
export function asset(path: string): string {
  return `${base}${path.replace(/^\/+/, '')}`;
}
