// Voting API client.
// When the site is built with PUBLIC_API_URL (the Cloudflare Worker's address), votes and results
// go to the real API. Without it, a LOCAL MOCK keeps votes in this browser only and mixes in
// made-up sample voters, so the pages can be developed and previewed without any backend.
import { keys, getJSON, setItem } from './storage';

export interface VotePayload {
  /** Random id created on the guest's device; a retry reuses it so a vote is never counted twice. */
  id: string;
  eventId: string;
  lang: string;
  /** questionId → chosen sweet ids */
  answers: Record<string, string[]>;
  /** sweetId (or "general") → private comment text */
  comments: Record<string, string>;
  /** Honeypot: always empty for real guests. */
  website: string;
}

export interface QuestionTally {
  /** How many respondents answered this question. */
  answered: number;
  /** sweetId → number of respondents who chose it. */
  counts: Record<string, number>;
}

export interface ResultsData {
  eventId: string;
  totalRespondents: number;
  questions: Record<string, QuestionTally>;
  /** True when the numbers are preview sample data. */
  sample: boolean;
}

const API_URL = (import.meta.env.PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
const TIMEOUT_MS = 20_000;

/** A request the API answered with an error. `code` is the API's short error name, if any. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`API error ${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

export function newSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for plain-http local network testing, where randomUUID is unavailable.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Resolves only once the server has confirmed the vote is saved. Throws on any failure. */
export async function submitVote(payload: VotePayload): Promise<void> {
  if (!API_URL) return mockSubmit(payload);
  const res = await request('/api/votes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await readJson(res);
  if (!res.ok || !isRecord(body) || body.ok !== true) throw new ApiError(res.status, errorCode(body));
}

export async function getResults(
  eventId: string,
  questions: { id: string; type: 'single' | 'multi' }[],
  sweetIds: string[],
): Promise<ResultsData> {
  if (!API_URL) return mockResults(eventId, questions, sweetIds);
  const res = await request('/api/results', { method: 'GET', cache: 'no-store' });
  const body = await readJson(res);
  if (!res.ok || !isRecord(body)) throw new ApiError(res.status, errorCode(body));
  return parseResults(body, eventId, questions, sweetIds);
}

// ---------------------------------------------------------------------------
// Real API (Stage 2)
// ---------------------------------------------------------------------------

async function request(path: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${API_URL}${path}`, { ...init, mode: 'cors', credentials: 'omit', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function errorCode(body: unknown): string {
  return isRecord(body) && typeof body.error === 'string' ? body.error : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const count = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0);

/** Keeps only the numbers the page needs, for the questions and sweets it knows. */
function parseResults(
  body: Record<string, unknown>,
  eventId: string,
  questionList: { id: string }[],
  sweetIds: string[],
): ResultsData {
  if (body.eventId !== eventId || !isRecord(body.questions)) throw new ApiError(200, 'unexpected_results');
  const questions: Record<string, QuestionTally> = {};
  for (const { id } of questionList) {
    const q = body.questions[id];
    const counts = isRecord(q) && isRecord(q.counts) ? q.counts : {};
    questions[id] = {
      answered: isRecord(q) ? count(q.answered) : 0,
      counts: Object.fromEntries(sweetIds.map((s) => [s, count(counts[s])])),
    };
  }
  return { eventId, totalRespondents: count(body.totalRespondents), questions, sample: false };
}

// ---------------------------------------------------------------------------
// Local mock (used when PUBLIC_API_URL is not set)
// ---------------------------------------------------------------------------

interface StoredVote {
  id: string;
  answers: Record<string, string[]>;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function mockSubmit(payload: VotePayload): Promise<void> {
  await delay(700);
  // Add ?mockFail to the page address to try the "could not send" message.
  if (new URLSearchParams(location.search).has('mockFail')) {
    throw new Error('Simulated network failure');
  }
  const key = keys.mockVotes(payload.eventId);
  const votes = getJSON<StoredVote[]>(key) ?? [];
  if (!votes.some((v) => v.id === payload.id)) {
    // Comments are deliberately NOT kept, mirroring the real rule that they are never public.
    votes.push({ id: payload.id, answers: payload.answers });
    setItem(key, JSON.stringify(votes));
  }
}

async function mockResults(
  eventId: string,
  questionList: { id: string; type: 'single' | 'multi' }[],
  sweetIds: string[],
): Promise<ResultsData> {
  await delay(250);
  const votes = [...sampleVotes(questionList, sweetIds), ...(getJSON<StoredVote[]>(keys.mockVotes(eventId)) ?? [])];
  const questions: Record<string, QuestionTally> = {};
  for (const { id: q } of questionList) {
    const counts: Record<string, number> = Object.fromEntries(sweetIds.map((id) => [id, 0]));
    let answered = 0;
    for (const v of votes) {
      const picks = v.answers[q] ?? [];
      if (picks.length) answered++;
      for (const id of picks) if (id in counts) counts[id]++;
    }
    questions[q] = { answered, counts };
  }
  return { eventId, totalRespondents: votes.length, questions, sample: true };
}

/** 24 made-up preview respondents, the same every time, so the results page has something to show.
 *  Some of them skip questions, as real guests may. */
function sampleVotes(questionList: { id: string; type: 'single' | 'multi' }[], sweetIds: string[]): StoredVote[] {
  let seed = 20261219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  // First question: a clear winner, a tie for second place, and two people who skipped it.
  const firstSpread = [7, 5, 5, 3, 1, 1, 0, 0];
  const firsts = firstSpread.flatMap((n, i) => Array<string>(n).fill(sweetIds[i % sweetIds.length]));
  while (firsts.length < 24) firsts.push('');
  return firsts.map((first, i) => {
    const answers: Record<string, string[]> = {};
    questionList.forEach((q, qi) => {
      if (qi === 0) answers[q.id] = first ? [first] : [];
      else if (q.type === 'multi') answers[q.id] = sweetIds.filter(() => rand() < 0.38);
      else answers[q.id] = rand() < 0.7 ? [sweetIds[sweetIds.length - 1 - Math.floor(rand() * rand() * sweetIds.length)]] : [];
    });
    return { id: `sample-${i}`, answers };
  });
}
