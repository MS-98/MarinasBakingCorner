// Results page: unlocks on a device that has voted, then draws totals from public aggregates only.
import { getResults, type QuestionTally } from './api';
import { keys, hasVoted, getItem, removeItem } from './storage';

interface ResultsConfig {
  eventId: string;
  questions: { id: string; type: 'single' | 'multi'; podium: boolean; title: string; topLabel: string }[];
  sweets: { id: string; name: string; icon: string }[];
  strings: Record<
    | 'votedOne'
    | 'votedMany'
    | 'noVotes'
    | 'tied'
    | 'and'
    | 'ofAnswered'
    | 'answeredNote'
    | 'answeredNoteOne'
    | 'multiNote'
    | 'place1'
    | 'place2'
    | 'place3'
    | 'resultsError',
    string
  >;
}

const cfg = JSON.parse(document.getElementById('results-config')!.textContent!) as ResultsConfig;
const s = cfg.strings;
const locked = document.getElementById('results-locked')!;
const view = document.getElementById('results-view')!;
const statusEl = document.getElementById('results-status')!;
const sections = document.getElementById('results-sections')!;
const sweetIndex = new Map(cfg.sweets.map((sw, i) => [sw.id, i]));

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(sweet: ResultsConfig['sweets'][number], size: number): HTMLImageElement {
  const img = el('img', 'result-icon');
  img.src = sweet.icon;
  img.alt = '';
  img.width = size;
  img.height = size;
  return img;
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${s.and} ${names[names.length - 1]}`;
}

interface Row {
  sweet: ResultsConfig['sweets'][number];
  count: number;
  rank: number;
}

function rank(tally: QuestionTally): Row[] {
  const rows = cfg.sweets
    .map((sweet) => ({ sweet, count: tally.counts[sweet.id] ?? 0, rank: 0 }))
    .sort((a, b) => b.count - a.count || sweetIndex.get(a.sweet.id)! - sweetIndex.get(b.sweet.id)!);
  rows.forEach((r, i) => (r.rank = i > 0 && r.count === rows[i - 1].count ? rows[i - 1].rank : i + 1));
  return rows;
}

function renderQuestion(q: ResultsConfig['questions'][number], tally: QuestionTally, total: number): HTMLElement {
  const section = el('section', 'result-block');
  const headingId = `result-${q.id}`;
  section.setAttribute('aria-labelledby', headingId);
  const h2 = el('h2', 'result-block__title', q.title);
  h2.id = headingId;
  section.append(h2);

  // Every question is optional, so percentages are out of the people who answered that question.
  const denominator = tally.answered;
  if (denominator === 0) {
    section.append(el('p', 'result-empty', s.noVotes));
    return section;
  }

  const rows = rank(tally);
  const winners = rows.filter((r) => r.rank === 1 && r.count > 0);
  const winnerLine = el('p', 'result-winner');
  const label = el('strong', undefined, `${winners.length > 1 ? s.tied : q.topLabel}: `);
  winnerLine.append(label, document.createTextNode(listNames(winners.map((w) => w.sweet.name))));
  section.append(winnerLine);

  if (q.podium) {
    const top = podiumRows(rows);
    if (top.length) section.append(renderPodium(top));
  }

  const list = el('ol', 'bars');
  list.setAttribute('role', 'list');
  for (const r of rows) {
    const pct = Math.round((r.count / denominator) * 100);
    const li = el('li', `bar${r.rank === 1 && r.count > 0 ? ' bar--top' : ''}`);
    const head = el('div', 'bar__head');
    head.append(icon(r.sweet, 40), el('span', 'bar__name', r.sweet.name));
    const figure = fill(s.ofAnswered, { count: r.count, total: denominator });
    head.append(el('span', 'bar__figure', `${figure} · ${pct}%`));
    const track = el('div', 'bar__track');
    track.setAttribute('aria-hidden', 'true');
    const fillEl = el('div', 'bar__fill');
    fillEl.style.width = `${pct}%`;
    track.append(fillEl);
    li.append(head, track);
    list.append(li);
  }
  section.append(list);

  const answered = denominator === 1 ? fill(s.answeredNoteOne, { n: total }) : fill(s.answeredNote, { m: denominator, n: total });
  section.append(el('p', 'result-note', q.type === 'multi' ? `${answered} ${s.multiNote}` : answered));
  return section;
}

/** Up to three places. A group of tied sweets is shown whole or not at all, so the podium never
 *  silently leaves out one of several equal sweets (the "Tied: …" line and the bars show them all). */
function podiumRows(rows: Row[]): Row[] {
  const top: Row[] = [];
  const voted = rows.filter((r) => r.count > 0);
  for (const rank of new Set(voted.map((r) => r.rank))) {
    const group = voted.filter((r) => r.rank === rank);
    if (top.length + group.length > 3) break;
    top.push(...group);
  }
  return top;
}

function renderPodium(top: Row[]): HTMLElement {
  const places = [s.place1, s.place2, s.place3];
  const podium = el('ol', 'podium');
  podium.setAttribute('role', 'list');
  top.forEach((r, i) => {
    const li = el('li', `podium__item podium__item--${i + 1}`);
    li.append(icon(r.sweet, 72), el('span', 'podium__name', r.sweet.name), el('span', 'podium__count', String(r.count)));
    const step = el('span', 'podium__step', places[Math.min(r.rank, 3) - 1]);
    li.append(step);
    podium.append(li);
  });
  return podium;
}

async function show(): Promise<void> {
  if (!hasVoted(cfg.eventId)) {
    statusEl.textContent = '';
    locked.hidden = false;
    return;
  }

  try {
    const data = await getResults(
      cfg.eventId,
      cfg.questions.map((q) => ({ id: q.id, type: q.type })),
      cfg.sweets.map((sw) => sw.id),
    );
    const total = data.totalRespondents;
    document.getElementById('results-total')!.textContent =
      total === 0 ? s.noVotes : total === 1 ? s.votedOne : fill(s.votedMany, { n: total });
    document.getElementById('results-sample')!.hidden = !data.sample;
    if (getItem(keys.justVoted, 'session')) {
      document.getElementById('results-thanks')!.hidden = false;
      removeItem(keys.justVoted, 'session');
    }
    sections.replaceChildren(
      ...cfg.questions.map((q) => renderQuestion(q, data.questions[q.id] ?? { answered: 0, counts: {} }, total)),
    );
    statusEl.textContent = '';
    view.hidden = false;
  } catch {
    statusEl.textContent = s.resultsError;
  }
}

show();
