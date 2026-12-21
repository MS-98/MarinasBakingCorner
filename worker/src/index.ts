// Nor Tari Cookie Awards voting API: one small Cloudflare Worker in front of one D1 database.
//
// Routes (everything else is 404):
//   OPTIONS /api/votes, /api/results  CORS preflight, allowed website origins only
//   POST    /api/votes                save one vote (answers + private comments) atomically
//   GET     /api/results              public totals only; never reads the private comments
//
// The sweets and questions come from the same awards.json the website uses, so the API
// accepts exactly what the form offers.
import awards from '../../src/data/awards.json';

export interface Env {
  DB: D1Database;
  /** Comma-separated website origins allowed to send votes, e.g. "https://name.github.io". */
  ALLOWED_ORIGINS: string;
  /** Secret salt for the daily rate-limit hash. Set with `wrangler secret put IP_HASH_SALT`. */
  IP_HASH_SALT?: string;
  /** "true" while voting is open. */
  VOTING_OPEN: string;
  /** Votes accepted per hour from one network. */
  RATE_LIMIT_PER_HOUR?: string;
}

// 8 × 2,000 + 4,000 characters of Armenian text (2 bytes each in UTF-8) fit with room to spare.
const MAX_BODY_BYTES = 64 * 1024;
const MAX_COMMENT_CHARS = 2000;
const MAX_GENERAL_CHARS = 4000;
const GENERAL = 'general';
const LANGS = new Set(['en', 'hy']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const questionTypes = new Map(awards.questions.map((q) => [q.id, q.type as 'single' | 'multi']));
const sweetIds = awards.sweets.map((s) => s.id);
const sweetSet = new Set(sweetIds);

export default {
  async fetch(request, env): Promise<Response> {
    const origin = allowedOrigin(request, env);
    try {
      return await route(request, env, origin);
    } catch (err) {
      // Never log request bodies: they may contain private comments.
      console.error('Unhandled error:', err instanceof Error ? err.message : String(err));
      return json(500, { error: 'server_error' }, origin);
    }
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env, origin: string | null): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname !== '/api/votes' && pathname !== '/api/results') return json(404, { error: 'not_found' }, origin);

  const methods = pathname === '/api/votes' ? 'POST' : 'GET';
  if (request.method === 'OPTIONS') {
    if (!origin) return json(403, { error: 'origin_not_allowed' }, null);
    return new Response(null, {
      status: 204,
      headers: {
        ...corsHeaders(origin),
        'Access-Control-Allow-Methods': `${methods}, OPTIONS`,
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (request.method !== methods) {
    return json(405, { error: 'method_not_allowed' }, origin, { Allow: `${methods}, OPTIONS` });
  }
  return pathname === '/api/votes' ? saveVote(request, env, origin) : getResults(env, origin);
}

// ---------------------------------------------------------------------------
// POST /api/votes
// ---------------------------------------------------------------------------

async function saveVote(request: Request, env: Env, origin: string | null): Promise<Response> {
  // A cheap filter against other websites posting votes. Scripts can fake this header;
  // the real privacy protection is that no route ever returns the private comments.
  if (!origin) return json(403, { error: 'origin_not_allowed' }, null);
  if (env.VOTING_OPEN !== 'true') return json(403, { error: 'voting_closed' }, origin);

  const contentType = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(contentType)) return json(415, { error: 'unsupported_media_type' }, origin);

  const text = await readLimited(request, MAX_BODY_BYTES);
  if (text === null) return json(413, { error: 'too_large' }, origin);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'invalid_json' }, origin);
  }

  const vote = parseVote(body);
  if ('error' in vote) return json(400, { error: vote.error }, origin);
  // Honeypot filled in: almost certainly a bot. Pretend success and store nothing.
  if (vote.honeypot) return json(201, { ok: true }, origin);

  if (!env.IP_HASH_SALT) {
    console.error('IP_HASH_SALT is not set; refusing to accept votes.');
    return json(500, { error: 'server_misconfigured' }, origin);
  }

  // A retry of a vote that was already saved (its reply was lost): report success again,
  // without writing anything. The stored vote is never changed.
  if (await submissionExists(env, vote.id)) return json(200, { ok: true }, origin);

  const now = Math.floor(Date.now() / 1000);
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  const clientHash = await sha256Hex(`${env.IP_HASH_SALT}|${ip}|${day}`);

  const limit = positiveInt(env.RATE_LIMIT_PER_HOUR, 30);
  const rateLimited = () => json(429, { error: 'rate_limited' }, origin, { 'Retry-After': '600' });

  // One batch = one transaction: the submission, its answers and its comments are saved
  // together or not at all. The rate limit is checked inside the same INSERT, so votes sent in
  // parallel can't slip past it. If the limit is reached, no submission row is written, the answer
  // and comment rows then break their link to it (foreign key), and the whole batch is undone.
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO submissions (id, event_id, created_at, lang, client_hash)
       SELECT ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM submissions WHERE client_hash = ? AND created_at > ?) < ?`,
    ).bind(vote.id, awards.eventId, now, vote.lang, clientHash, clientHash, now - 3600, limit),
  ];
  const choiceRows = vote.answers.flatMap(([q, ids]) => ids.map((s) => [vote.id, q, s]));
  statements.push(...multiInsert(env, 'INSERT INTO choices (submission_id, question_id, sweet_id) VALUES', choiceRows));
  const feedbackRows = vote.comments.map(([s, text]) => [vote.id, s, text]);
  statements.push(...multiInsert(env, 'INSERT INTO feedback (submission_id, sweet_id, body) VALUES', feedbackRows));

  let saved: D1Result[];
  try {
    saved = await env.DB.batch(statements);
  } catch (err) {
    // Two copies of the same vote arriving at the same moment: the second one hits the
    // primary key, its whole batch is rolled back, and the first one stands.
    if (await submissionExists(env, vote.id)) return json(200, { ok: true }, origin);
    // Otherwise the usual cause is the rate limit (the submission row was not written).
    if (/FOREIGN KEY/i.test(err instanceof Error ? err.message : String(err))) return rateLimited();
    throw err;
  }
  // A vote with no answers and no comments has nothing else in the batch to fail.
  if (!saved[0]?.meta.changes) return rateLimited();
  return json(201, { ok: true }, origin);
}

interface ParsedVote {
  id: string;
  lang: string;
  answers: [string, string[]][];
  comments: [string, string][];
  honeypot: boolean;
}

/** Checks a vote against awards.json. Every question and every comment is optional. */
function parseVote(data: unknown): ParsedVote | { error: string } {
  if (!isRecord(data)) return { error: 'invalid_body' };

  const { id, eventId, lang, answers = {}, comments = {}, website = '' } = data;
  if (typeof id !== 'string' || !UUID.test(id)) return { error: 'invalid_id' };
  if (eventId !== awards.eventId) return { error: 'wrong_event' };
  if (typeof lang !== 'string' || !LANGS.has(lang)) return { error: 'invalid_lang' };
  if (typeof website !== 'string') return { error: 'invalid_body' };

  if (!isRecord(answers)) return { error: 'invalid_answers' };
  const parsedAnswers: [string, string[]][] = [];
  for (const [questionId, picks] of Object.entries(answers)) {
    const type = questionTypes.get(questionId);
    if (!type) return { error: 'unknown_question' };
    if (!Array.isArray(picks)) return { error: 'invalid_answers' };
    if (!picks.every((p): p is string => typeof p === 'string' && sweetSet.has(p))) return { error: 'unknown_sweet' };
    if (new Set(picks).size !== picks.length) return { error: 'duplicate_choice' };
    if (type === 'single' && picks.length > 1) return { error: 'too_many_choices' };
    if (picks.length) parsedAnswers.push([questionId, picks]);
  }

  if (!isRecord(comments)) return { error: 'invalid_comments' };
  const parsedComments: [string, string][] = [];
  for (const [key, value] of Object.entries(comments)) {
    if (key !== GENERAL && !sweetSet.has(key)) return { error: 'unknown_sweet' };
    if (typeof value !== 'string') return { error: 'invalid_comments' };
    const text = cleanText(value);
    if (text.length > (key === GENERAL ? MAX_GENERAL_CHARS : MAX_COMMENT_CHARS)) return { error: 'comment_too_long' };
    if (text) parsedComments.push([key, text]);
  }

  return { id, lang, answers: parsedAnswers, comments: parsedComments, honeypot: website.trim() !== '' };
}

/** Plain text only: normalise line breaks, drop invisible control and text-direction characters, trim. */
function cleanText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
}

// ---------------------------------------------------------------------------
// GET /api/results: totals only
// ---------------------------------------------------------------------------

async function getResults(env: Env, origin: string | null): Promise<Response> {
  const ev = awards.eventId;
  const [total, answered, counts] = await env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM submissions WHERE event_id = ?').bind(ev),
    env.DB.prepare(
      `SELECT c.question_id AS q, COUNT(DISTINCT c.submission_id) AS n
         FROM choices c JOIN submissions s ON s.id = c.submission_id
        WHERE s.event_id = ? GROUP BY c.question_id`,
    ).bind(ev),
    env.DB.prepare(
      `SELECT c.question_id AS q, c.sweet_id AS sweet, COUNT(*) AS n
         FROM choices c JOIN submissions s ON s.id = c.submission_id
        WHERE s.event_id = ? GROUP BY c.question_id, c.sweet_id`,
    ).bind(ev),
  ]);

  // Only the questions and sweets that are currently configured are reported.
  const questions: Record<string, { answered: number; counts: Record<string, number> }> = {};
  for (const q of awards.questions) {
    questions[q.id] = { answered: 0, counts: Object.fromEntries(sweetIds.map((s) => [s, 0])) };
  }
  for (const row of answered.results as { q: string; n: number }[]) {
    if (questions[row.q]) questions[row.q].answered = row.n;
  }
  for (const row of counts.results as { q: string; sweet: string; n: number }[]) {
    if (questions[row.q] && sweetSet.has(row.sweet)) questions[row.q].counts[row.sweet] = row.n;
  }

  const totalRespondents = (total.results[0] as { n: number } | undefined)?.n ?? 0;
  return json(200, { eventId: ev, totalRespondents, questions }, origin);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function allowedOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  // Browsers send the host in lowercase; the setting may have been typed with capitals.
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
  return allowed.includes(origin.toLowerCase()) ? origin : null;
}

function corsHeaders(origin: string | null): Record<string, string> {
  return origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };
}

function json(status: number, body: unknown, origin: string | null, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(origin),
      ...extra,
    },
  });
}

/** Reads the body as text, or returns null as soon as it exceeds `max` bytes. */
async function readLimited(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Multi-row INSERTs, at most 30 rows (90 bound values) each, under D1's 100-parameter limit. */
function multiInsert(env: Env, sql: string, rows: unknown[][]): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += 30) {
    const chunk = rows.slice(i, i + 30);
    const placeholders = chunk.map((r) => `(${r.map(() => '?').join(', ')})`).join(', ');
    out.push(env.DB.prepare(`${sql} ${placeholders}`).bind(...chunk.flat()));
  }
  return out;
}

async function submissionExists(env: Env, id: string): Promise<boolean> {
  return (await env.DB.prepare('SELECT 1 FROM submissions WHERE id = ?').bind(id).first()) !== null;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
