// Backend checks against the real Worker and a fresh local D1 database. No Cloudflare account needed.
// Run with: npm run test:worker
//
// Starts its own Worker on port 8787 (stop any `npm run worker:dev` first), runs every check,
// prints PASS/FAIL for each, and exits with an error code if anything failed.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = path.join(root, '.wrangler/smoke-state');
const API = 'http://localhost:8787';
const SITE = 'http://localhost:4322';
const RATE = 5;
const awards = JSON.parse(readFileSync(path.join(root, 'src/data/awards.json'), 'utf8'));
const [A, B, C, D] = awards.sweets.map((s) => s.id);
const wrangler = path.join(root, 'node_modules/.bin/wrangler');

let failures = 0;
let ipCounter = 0;
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, ok: !!condition });
  if (!condition) failures++;
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${!condition && detail ? `\n      ${detail}` : ''}`);
}

const uuid = () => crypto.randomUUID();
const newIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

function vote(overrides = {}) {
  return { id: uuid(), eventId: awards.eventId, lang: 'en', answers: {}, comments: {}, website: '', ...overrides };
}

async function post(body, { ip = newIp(), origin = SITE, type = 'application/json', raw } = {}) {
  const headers = { 'CF-Connecting-IP': ip };
  if (origin) headers.Origin = origin;
  if (type) headers['Content-Type'] = type;
  const res = await fetch(`${API}/api/votes`, { method: 'POST', headers, body: raw ?? JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

async function results_() {
  const res = await fetch(`${API}/api/results`, { headers: { Origin: SITE } });
  return { status: res.status, json: await res.json(), headers: res.headers };
}

function sql(command) {
  const out = execFileSync(
    wrangler,
    ['d1', 'execute', 'mbc-votes', '--local', '--persist-to', STATE, '--config', 'worker/wrangler.jsonc', '--json', '--command', command],
    { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] },
  ).toString();
  return JSON.parse(out)[0].results;
}

const countRows = (table) => sql(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;

function startWorker(extra = []) {
  const child = spawn(
    'node',
    // The allowed origin is deliberately written with capitals: browsers send it in lowercase.
    ['scripts/local-worker.mjs', '--state', STATE, '--port', '8787', '--rate', String(RATE), '--origins', 'http://LocalHost:4322', ...extra],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  child.log = () => log;
  return child;
}

async function waitForWorker(child) {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`${API}/api/results`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Worker did not start:\n${child.log()}`);
}

async function stopWorker(child) {
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {}
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`${API}/api/results`);
    } catch {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

// ---------------------------------------------------------------------------

rmSync(STATE, { recursive: true, force: true });
let worker = startWorker();
try {
  await waitForWorker(worker);
  await runOpenChecks();
  await stopWorker(worker);

  worker = startWorker(['--voting-open', 'false']);
  await waitForWorker(worker);
  await runClosedChecks();
  await stopWorker(worker);

  runExportChecks();
} catch (err) {
  failures++;
  console.error('FAIL  unexpected error:', err);
} finally {
  await stopWorker(worker);
}

console.log(`\n${results.filter((r) => r.ok).length} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

// ---------------------------------------------------------------------------

async function runOpenChecks() {
  const PRIVATE = 'PRIVATE-MARKER-7f3a';

  // Zero votes
  let r = await results_();
  check('results with no votes: total 0, every question answered 0', r.status === 200 && r.json.totalRespondents === 0 &&
    awards.questions.every((q) => r.json.questions[q.id].answered === 0 && Object.values(r.json.questions[q.id].counts).every((n) => n === 0)));
  check('results response has only eventId, totalRespondents, questions', JSON.stringify(Object.keys(r.json).sort()) === '["eventId","questions","totalRespondents"]');
  check('results are never cached', r.headers.get('cache-control') === 'no-store');

  // Empty vote and comment-only vote
  let res = await post(vote());
  check('a vote with no answers and no comments is accepted (201)', res.status === 201 && res.json?.ok === true, res.text);
  const commentOnly = vote({ lang: 'hy', comments: { [A]: `Շատ համով էր ${PRIVATE}`, general: `General ${PRIVATE}` } });
  res = await post(commentOnly);
  check('a vote with only private comments is accepted (201)', res.status === 201, res.text);
  check('CORS header returned for the allowed origin (setting written with capitals)', res.headers.get('access-control-allow-origin') === SITE);
  const stored = sql(`SELECT sweet_id, body FROM feedback WHERE submission_id = '${commentOnly.id}' ORDER BY sweet_id`);
  check('per-sweet and general comments are stored exactly (Armenian intact)', stored.length === 2 &&
    stored.find((x) => x.sweet_id === A)?.body === `Շատ համով էր ${PRIVATE}` && stored.find((x) => x.sweet_id === 'general')?.body === `General ${PRIVATE}`,
    JSON.stringify(stored));

  // Text cleaning and SQL safety
  const tricky = vote({ comments: { [B]: `  line one\r\nline two\u0007‮ =SUM(A1) ${PRIVATE}  `, [C]: `'); DROP TABLE submissions; -- ${PRIVATE}` } });
  res = await post(tricky);
  const trickyRows = sql(`SELECT sweet_id, body FROM feedback WHERE submission_id = '${tricky.id}'`);
  check('comment text is trimmed, line breaks normalised, control/direction characters removed', res.status === 201 &&
    trickyRows.find((x) => x.sweet_id === B)?.body === `line one\nline two =SUM(A1) ${PRIVATE}`, JSON.stringify(trickyRows));
  res = await post(vote({ comments: { [D]: `=HYPERLINK("http://x.example","click")`, [A]: '-5 stars, @me +1' } }));
  check('formula-like comments are accepted and stored as text', res.status === 201, res.text);
  check('SQL-like text is stored as plain text and the tables survive', trickyRows.find((x) => x.sweet_id === C)?.body.startsWith("'); DROP TABLE") && countRows('submissions') === 4);

  // Tallies: favorite A=2, B=2 (tie), C=1; again A=3, B=1, C=2; least: D=1
  const tallyVotes = [
    { favorite: [A], again: [A, C] },
    { favorite: [A], again: [A] },
    { favorite: [B], again: [A, B, C], least: [D] },
    { favorite: [B] },
    { favorite: [C], again: [] },
  ];
  for (const answers of tallyVotes) {
    res = await post(vote({ answers }));
    if (res.status !== 201) check('tally vote accepted', false, res.text);
  }
  r = await results_();
  const q = r.json.questions;
  check('total respondents counts every submission (4 + 5 = 9)', r.json.totalRespondents === 9, JSON.stringify(r.json));
  check('favorite: answered = 5, counts A2 B2 C1 (a tie at the top)', q.favorite.answered === 5 && q.favorite.counts[A] === 2 && q.favorite.counts[B] === 2 && q.favorite.counts[C] === 1, JSON.stringify(q.favorite));
  check('multiple choice: answered = 3 people, counts A3 B1 C2 (sum 6 > people)', q.again.answered === 3 && q.again.counts[A] === 3 && q.again.counts[B] === 1 && q.again.counts[C] === 2, JSON.stringify(q.again));
  check('an empty answer list does not count as answering', q.again.answered === 3);
  check('least: answered = 1, D = 1', q.least.answered === 1 && q.least.counts[D] === 1, JSON.stringify(q.least));
  check('results never contain private comment text', !JSON.stringify(r.json).includes(PRIVATE) && !JSON.stringify(r.json).includes('Շատ համով'));

  // Idempotency
  const dup = vote({ answers: { favorite: [D] }, comments: { [D]: `dup ${PRIVATE}` } });
  const first = await post(dup);
  const second = await post({ ...dup, answers: { favorite: [A] } });
  check('repeating a submission id returns success (200) without saving again', first.status === 201 && second.status === 200);
  check('repeated id: one submission, original answer kept', sql(`SELECT COUNT(*) AS n FROM submissions WHERE id = '${dup.id}'`)[0].n === 1 &&
    sql(`SELECT sweet_id FROM choices WHERE submission_id = '${dup.id}'`).map((x) => x.sweet_id).join() === D);
  const race = vote({ answers: { again: [A, B] } });
  const raced = await Promise.all(Array.from({ length: 6 }, () => post(race)));
  check('6 simultaneous copies of one vote: all succeed, stored once', raced.every((x) => x.status === 200 || x.status === 201) &&
    sql(`SELECT COUNT(*) AS n FROM submissions WHERE id = '${race.id}'`)[0].n === 1 &&
    sql(`SELECT COUNT(*) AS n FROM choices WHERE submission_id = '${race.id}'`)[0].n === 2, raced.map((x) => x.status).join());

  // Honeypot
  const before = countRows('submissions');
  res = await post(vote({ website: 'http://spam.example', answers: { favorite: [A] } }));
  check('honeypot filled in: reported as success but nothing stored', res.status === 201 && countRows('submissions') === before);

  // Rejections
  const reject = async (name, body, status, code, opts) => {
    const n = countRows('submissions');
    const x = await post(body, opts);
    check(name, x.status === status && (!code || x.json?.error === code) && countRows('submissions') === n, `${x.status} ${x.text}`);
  };
  await reject('unknown sweet id → 400', vote({ answers: { favorite: ['not-a-sweet'] } }), 400, 'unknown_sweet');
  await reject('unknown question id → 400', vote({ answers: { secret: [A] } }), 400, 'unknown_question');
  await reject('two answers to a single-choice question → 400', vote({ answers: { favorite: [A, B] } }), 400, 'too_many_choices');
  await reject('the same sweet twice in a multiple-choice answer → 400', vote({ answers: { again: [A, A] } }), 400, 'duplicate_choice');
  await reject('answers that are not a list → 400', vote({ answers: { again: A } }), 400, 'invalid_answers');
  await reject('a non-text sweet id → 400', vote({ answers: { favorite: [1] } }), 400, 'unknown_sweet');
  await reject('comment for an unknown sweet → 400', vote({ comments: { nope: 'x' } }), 400, 'unknown_sweet');
  await reject('comment that is not text → 400', vote({ comments: { [A]: 5 } }), 400, 'invalid_comments');
  await reject('per-sweet comment over 2,000 characters → 400', vote({ comments: { [A]: 'x'.repeat(2001) } }), 400, 'comment_too_long');
  await reject('"Anything else?" over 4,000 characters → 400', vote({ comments: { general: 'x'.repeat(4001) } }), 400, 'comment_too_long');
  res = await post(vote({ comments: { general: 'y'.repeat(4000), [A]: 'z'.repeat(2000) } }));
  check('comments exactly at the limits are accepted', res.status === 201, res.text);
  await reject('malformed submission id → 400', vote({ id: 'abc' }), 400, 'invalid_id');
  await reject('wrong event id → 400', vote({ eventId: 'other-event' }), 400, 'wrong_event');
  await reject('unknown language → 400', vote({ lang: 'fr' }), 400, 'invalid_lang');
  await reject('a JSON array instead of an object → 400', null, 400, 'invalid_body', { raw: '[1,2]' });
  await reject('broken JSON → 400', null, 400, 'invalid_json', { raw: '{"id":' });
  await reject('wrong content type → 415', vote(), 415, 'unsupported_media_type', { type: 'text/plain' });
  await reject('no Origin header → 403', vote(), 403, 'origin_not_allowed', { origin: null });
  await reject('a different website origin → 403', vote(), 403, 'origin_not_allowed', { origin: 'https://evil.example' });
  await reject('body over 64 KB → 413', null, 413, 'too_large', { raw: JSON.stringify(vote({ comments: { general: 'x'.repeat(70_000) } })) });
  // The largest vote the form allows, in Armenian (2 bytes per letter): must fit under the limit.
  const hy = (n) => 'Շնորհակալություն '.repeat(Math.ceil(n / 17)).slice(0, n);
  const biggest = vote({ comments: Object.fromEntries([...awards.sweets.map((sw) => [sw.id, hy(2000)]), ['general', hy(4000)]]) });
  res = await post(biggest);
  check(`the largest possible Armenian vote (${Math.round(Buffer.byteLength(JSON.stringify(biggest)) / 1024)} KB) is accepted`, res.status === 201, `${res.status} ${res.text}`);

  // Oversize body sent in chunks, without a Content-Length header
  const n = countRows('submissions');
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 80; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(1024)));
      controller.close();
    },
  });
  const chunked = await fetch(`${API}/api/votes`, {
    method: 'POST',
    headers: { Origin: SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': newIp() },
    body: stream,
    duplex: 'half',
  });
  check('oversize chunked body without Content-Length → 413', chunked.status === 413 && countRows('submissions') === n, String(chunked.status));

  // Routes and methods
  const status = async (url, init) => (await fetch(`${API}${url}`, init)).status;
  check('unknown routes → 404', (await status('/')) === 404 && (await status('/api/feedback')) === 404 && (await status('/api/comments')) === 404 && (await status('/api/results/x')) === 404);
  check('GET /api/votes → 405', (await status('/api/votes')) === 405);
  check('POST /api/results → 405', (await status('/api/results', { method: 'POST', headers: { Origin: SITE } })) === 405);
  const pre = await fetch(`${API}/api/votes`, { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST' } });
  check('CORS preflight from the site → 204 with POST and Content-Type allowed', pre.status === 204 &&
    pre.headers.get('access-control-allow-origin') === SITE && /POST/.test(pre.headers.get('access-control-allow-methods') ?? '') &&
    /content-type/i.test(pre.headers.get('access-control-allow-headers') ?? ''));
  const badPre = await fetch(`${API}/api/votes`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  check('CORS preflight from another website → 403, no allow-origin header', badPre.status === 403 && !badPre.headers.get('access-control-allow-origin'));
  const foreign = await fetch(`${API}/api/results`, { headers: { Origin: 'https://evil.example' } });
  check('results requested by another website carry no allow-origin header', foreign.status === 200 && !foreign.headers.get('access-control-allow-origin'));

  // Every public response, including errors, is free of private text
  // Rejected votes that CONTAIN private text must not echo it back.
  const bodies = [
    JSON.stringify((await results_()).json),
    (await post(vote({ answers: { favorite: ['x'] }, comments: { [A]: `echo ${PRIVATE}` } }))).text,
    (await post(vote({ comments: { [A]: `echo ${PRIVATE}`, nope: PRIVATE } }))).text,
    (await post(null, { raw: `{"comments":{"${A}":"${PRIVATE}"` })).text,
    (await post(vote({ comments: { [A]: PRIVATE } }), { origin: 'https://evil.example' })).text,
    await (await fetch(`${API}/api/feedback`)).text(),
  ];
  check('no public response, including rejections of votes with comments, contains comment text', bodies.every((b) => !b.includes(PRIVATE)), bodies.join(' | '));

  // Rate limit: RATE accepted from one network, then 429; a retry of a saved vote still succeeds
  const ip = '192.0.2.77';
  const saved = [];
  for (let i = 0; i < RATE; i++) {
    const v = vote({ answers: { favorite: [A] } });
    const x = await post(v, { ip });
    if (x.status === 201) saved.push(v);
  }
  const over = await post(vote(), { ip });
  const overWithAnswers = await post(vote({ answers: { favorite: [A] }, comments: { [A]: 'over the limit' } }), { ip });
  check('rate limit: a vote with answers and comments over the limit → 429, nothing stored', overWithAnswers.status === 429 &&
    sql("SELECT COUNT(*) AS n FROM feedback WHERE body = 'over the limit'")[0].n === 0, overWithAnswers.text);
  check(`rate limit: ${RATE} votes accepted from one network, the next one → 429`, saved.length === RATE && over.status === 429 && over.json?.error === 'rate_limited' && over.headers.get('retry-after'), `${saved.length} ${over.status}`);
  check('rate limit: retrying an already-saved vote still succeeds (200)', (await post(saved[0], { ip })).status === 200);
  check('rate limit: other networks are not affected', (await post(vote(), { ip: '192.0.2.78' })).status === 201);

  // Many votes at the same moment from one network cannot slip past the limit.
  const burstIp = '192.0.2.99';
  const burst = await Promise.all(Array.from({ length: 4 * RATE }, (_, i) => post(vote({ answers: i % 2 ? { favorite: [B] } : {} }), { ip: burstIp })));
  const accepted = burst.filter((x) => x.status === 201).length;
  check(`rate limit: ${4 * RATE} votes sent at once from one network → exactly ${RATE} accepted, the rest 429`,
    accepted === RATE && burst.every((x) => x.status === 201 || x.status === 429), burst.map((x) => x.status).join(','));
  check('the raw IP address is never stored', !JSON.stringify(sql('SELECT * FROM submissions')).includes('192.0.2.77'));
}

async function runClosedChecks() {
  const total = countRows('submissions');
  const res = await post(vote({ answers: { favorite: [A] } }));
  check('voting closed: new votes → 403 voting_closed, nothing stored', res.status === 403 && res.json?.error === 'voting_closed' && countRows('submissions') === total, res.text);
  const r = await results_();
  check('voting closed: results are still available', r.status === 200 && r.json.totalRespondents === total);
}

function runExportChecks() {
  const out = path.join(STATE, 'export-test.csv');
  const log = execFileSync('node', ['scripts/export-comments.mjs', '--local', '--state', STATE, '--out', out], { cwd: root }).toString();
  const csv = readFileSync(out, 'utf8');
  check('export runs against the local database and reports a count, not the text', /Saved \d+ comment/.test(log) && !log.includes('PRIVATE-MARKER'), log);
  check('export: UTF-8 byte-order mark for Excel', csv.charCodeAt(0) === 0xfeff);
  check('export: Armenian text preserved', csv.includes('Շատ համով էր'));
  check('export: per-sweet and "Anything else?" comments included', csv.includes(`"${awards.sweets[0].name.en}"`) && csv.includes('"Anything else?"'));
  check("export: a comment starting with = is written as '= and its quotes are doubled",
    csv.includes(`"'=HYPERLINK(""http://x.example"",""click"")"`));
  check("export: a comment starting with - is written as '-", csv.includes(`"'-5 stars, @me +1"`));
  check('export: no cell starts with a formula character', !/(^|,)"[=+\-@\t]/m.test(csv.slice(1)));
  check('export: line breaks inside a comment stay inside one quoted cell', /"line one\nline two/.test(csv));
  check('export: guests are shown as codes, not database ids', !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(csv) && /"G001"/.test(csv));
  rmSync(out, { force: true });

  // Nothing private is tracked by git.
  try {
    const tracked = execFileSync('git', ['ls-files'], { cwd: root }).toString().split('\n');
    const bad = tracked.filter((f) => /(^|\/)(private|\.wrangler)\/|\.dev\.vars|(^|\/)\.env|\.(csv|sqlite3?|db)$|backup.*\.sql$/.test(f));
    check('git tracks no private files, exports, local databases or secrets', bad.length === 0, bad.join(', '));
    const grep = spawnSync('git', ['grep', '-I', '-l', 'PRIVATE-MARKER-7f3a', '--', ':!worker/smoke-test.mjs'], { cwd: root });
    check('no tracked file contains comment text from this test run', grep.status === 1, grep.stdout.toString());
  } catch {
    console.log('SKIP  git checks (git not available)');
  }
}
