// Typed access to awards.json, plus a build-time sanity check.
// Edit awards.json to change sweets or questions; no code changes are needed.
import raw from './awards.json';
import type { Lang } from '../i18n/ui';

export type Localized = Record<Lang, string>;

export interface Sweet {
  id: string;
  demo?: boolean;
  icon: string;
  name: Localized;
}

export interface Question {
  id: string;
  type: 'single' | 'multi';
  required: boolean;
  /** Show a 1st/2nd/3rd podium on the results page (meant for the favorite question). */
  podium?: boolean;
  title: Localized;
  hint: Localized;
  resultTitle: Localized;
  /** Label before the top answer on the results page, e.g. "Winner". Defaults to "Most chosen". */
  topLabel?: Localized;
}

export interface Awards {
  eventId: string;
  sweets: Sweet[];
  questions: Question[];
}

export const awards = raw as Awards;

// Fail the build early if the data file is inconsistent.
const ids = new Set<string>();
for (const s of awards.sweets) {
  if (!/^[a-z0-9-]+$/.test(s.id)) throw new Error(`awards.json: bad sweet id "${s.id}"`);
  if (ids.has(s.id)) throw new Error(`awards.json: duplicate sweet id "${s.id}"`);
  if (!s.name?.en || !s.name?.hy) throw new Error(`awards.json: sweet "${s.id}" needs en and hy names`);
  ids.add(s.id);
}
for (const q of awards.questions) {
  if (q.type !== 'single' && q.type !== 'multi') throw new Error(`awards.json: question "${q.id}" has unknown type`);
  for (const key of ['title', 'hint', 'resultTitle'] as const) {
    if (!q[key]?.en || !q[key]?.hy) throw new Error(`awards.json: question "${q.id}" needs en and hy ${key}`);
  }
}

export const sweetById = new Map(awards.sweets.map((s) => [s.id, s]));
export const hasDemoSweets = awards.sweets.some((s) => s.demo);
