// Backend checks against the separate TEST Worker and TEST database on Cloudflare.
// It never contacts the real Worker or the real votes: only mbc-votes-test is accepted.
//
//   npx wrangler deploy --config worker/wrangler.jsonc --env test --var VOTING_OPEN:true   (open for testing)
//   npm run test:cloud -- https://mbc-votes-test.<subdomain>.workers.dev
//   npx wrangler deploy --config worker/wrangler.jsonc --env test                          (close again)
//
// The test database is emptied before and after the run. The hourly limit of 30 votes per network is
// tested for real, from this computer's own address: Cloudflare sets the address, a test can't fake it.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamily } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// One address family, so every request comes from the same network address.
setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamily(false);

const API = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https:\/\/mbc-votes-test\.[a-z0-9-]+\.workers\.dev$/.test(API)) {
  console.error('Give the TEST Worker address: https://mbc-votes-test.<subdomain>.workers.dev');
  process.exit(1);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'http://localhost:4322';
const LIMIT = 30;
const PRIVATE = 'CLOUD-PRIVATE-MARKER-5d1e';
const awards = JSON.parse(readFileSync(path.join(root, 'src/data/awards.json'), 'utf8'));
const [A, B, C, D] = awards.sweets.map((s) => s.id);

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  ok ? passed++ : failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
}
function sql(command) {
  const out = execFileSync(
    path.join(root, 'node_modules/.bin/wrangler'),
    ['d1', 'execute', 'mbc-votes-test', '--remote', '--env', 'test', '--config', 'worker/wrangler.jsonc', '--json', '--command', command],
    { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] },
  ).toString();
  return JSON.parse(out).at(-1).results;
}
const empty = () => sql('DELETE FROM feedback; DELETE FROM choices; DELETE FROM submissions;');
const vote = (o = {}) => ({ id: crypto.randomUUID(), eventId: awards.eventId, lang: 'en', answers: {}, comments: {}, website: '', ...o });
async function post(body, { origin = SITE, type = 'application/json', raw } = {}) {
  const res = await fetch(`${API}/api/votes`, {
    method: 'POST',
    headers: { 'Content-Type': type, ...(origin ? { Origin: origin } : {}) },
    body: raw ?? JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
const results = async () => (await fetch(`${API}/api/results`, { headers: { Origin: SITE } })).json();

const csvFile = path.join(root, 'private/TEST-cloud-export.csv');
try {
  empty();
  let r = await results();
  check('empty test database: 0 respondents', r.totalRespondents === 0, JSON.stringify(r));

  // Every accepted vote is kept here, so the totals can be worked out independently.
  const accepted = [];
  const send = async (v) => {
    const x = await post(v);
    if (x.status === 201) accepted.push(v);
    return x;
  };
  let x = await send(vote());
  check('an empty vote is accepted (201)', x.status === 201, `${x.status} ${x.text}`);
  const hy = vote({ lang: 'hy', comments: { [A]: `Շատ համով էր ${PRIVATE}`, [B]: `=SUM(A1) ${PRIVATE}`, general: `Շնորհավոր Նոր տարի՜ ${PRIVATE}` } });
  x = await send(hy);
  check('an Armenian vote with private comments is accepted', x.status === 201, x.text);
  check('CORS header for the allowed origin', x.headers.get('access-control-allow-origin') === SITE);
  for (const answers of [
    { favorite: [A], again: [A, C] }, { favorite: [A], again: [A] },
    { favorite: [B], again: [A, B, C], least: [D] }, { favorite: [B] }, { favorite: [C], again: [] },
  ]) await send(vote({ answers }));
  r = await results();
  check('totals: 7 people; favorite A2 B2 C1; again A3 B1 C2 from 3 people; least D1',
    r.totalRespondents === 7 && r.questions.favorite.answered === 5 && r.questions.favorite.counts[A] === 2 && r.questions.favorite.counts[B] === 2 &&
    r.questions.favorite.counts[C] === 1 && r.questions.again.answered === 3 && r.questions.again.counts[A] === 3 && r.questions.again.counts[B] === 1 &&
    r.questions.again.counts[C] === 2 && r.questions.least.answered === 1 && r.questions.least.counts[D] === 1, JSON.stringify(r));

  const dup = vote({ answers: { favorite: [D] } });
  const first = await send(dup);
  const second = await post({ ...dup, answers: { favorite: [A] } });
  check('the same vote sent twice: 201 then 200', first.status === 201 && second.status === 200, `${first.status} ${second.status}`);
  const race = vote({ answers: { again: [A, B] } });
  const raced = await Promise.all(Array.from({ length: 6 }, () => post(race)));
  accepted.push(race);
  check('6 simultaneous copies of one vote all succeed', raced.every((y) => y.status === 200 || y.status === 201), raced.map((y) => y.status).join());
  check('duplicates stored once, the original answer kept',
    sql(`SELECT COUNT(*) AS n FROM submissions WHERE id IN ('${dup.id}','${race.id}')`)[0].n === 2 &&
    sql(`SELECT sweet_id FROM choices WHERE submission_id='${dup.id}'`).map((y) => y.sweet_id).join() === D);

  const reject = async (name, status, body, opts) => {
    const y = await post(body, opts);
    check(`${name} → ${status}`, y.status === status && !y.text.includes(PRIVATE), `${y.status} ${y.text.slice(0, 200)}`);
  };
  await reject('unknown sweet', 400, vote({ answers: { favorite: ['nope'] }, comments: { [A]: PRIVATE } }));
  await reject('two answers to a single-choice question', 400, vote({ answers: { favorite: [A, B] } }));
  await reject('another website', 403, vote({ comments: { [A]: PRIVATE } }), { origin: 'https://evil.example' });
  await reject('the public website (the test Worker is not for guests)', 403, vote(), { origin: 'https://ms-98.github.io' });
  await reject('no Origin', 403, vote(), { origin: null });
  await reject('broken JSON', 400, null, { raw: '{"id":' });
  await reject('body over 64 KB', 413, null, { raw: JSON.stringify(vote({ comments: { general: 'x'.repeat(70_000) } })) });
  const bot = vote({ website: 'spam', answers: { favorite: [A] } });
  x = await post(bot);
  check('spam-trap vote: looks accepted, stored nowhere', x.status === 201 && sql(`SELECT COUNT(*) AS n FROM submissions WHERE id='${bot.id}'`)[0].n === 0);
  const code = async (p, init) => (await fetch(`${API}${p}`, init)).status;
  check('no public route for comments, exports or anything else (404); wrong methods 405',
    (await Promise.all(['/', '/api/feedback', '/api/comments', '/api/export', '/api/submissions'].map((p) => code(p)))).every((s) => s === 404) &&
    (await code('/api/votes')) === 405 && (await code('/api/results', { method: 'POST' })) === 405);

  // Rate limit: fill the rest of this hour's allowance with votes sent at the same moment.
  const room = LIMIT - accepted.length;
  const many = Array.from({ length: LIMIT + 10 }, (_, i) => vote({ answers: { favorite: [[A, B, C, D][i % 4]] } }));
  const burst = await Promise.all(many.map((v) => post(v)));
  burst.forEach((y, i) => y.status === 201 && accepted.push(many[i]));
  const ok = burst.filter((y) => y.status === 201).length;
  check(`rate limit: ${many.length} votes at once with ${room} left this hour → exactly ${room} accepted, the rest 429`,
    ok === room && burst.every((y) => y.status === 201 || y.status === 429), burst.map((y) => y.status).join());
  x = await post(vote({ answers: { favorite: [A] }, comments: { general: 'over the limit' } }));
  check('rate limit: the next vote → 429 with a clear code', x.status === 429 && x.json?.error === 'rate_limited', `${x.status} ${x.text}`);
  check('rate limit: a retry of a saved vote still succeeds', (await post(dup)).status === 200);

  // Independent recount of everything that was accepted.
  r = await results();
  const expected = Object.fromEntries(awards.questions.map((q) => {
    const picks = accepted.map((v) => v.answers[q.id] ?? []).filter((p) => p.length);
    return [q.id, { answered: picks.length, counts: Object.fromEntries(awards.sweets.map((s) => [s.id, picks.filter((p) => p.includes(s.id)).length])) }];
  }));
  check(`public totals equal an independent recount of all ${accepted.length} accepted votes`,
    r.totalRespondents === accepted.length && JSON.stringify(r.questions) === JSON.stringify(expected), `${JSON.stringify(r)}\n      ${JSON.stringify(expected)}`);
  check('public totals contain no comment text and only the 3 expected fields',
    !JSON.stringify(r).includes(PRIVATE) && Object.keys(r).sort().join() === 'eventId,questions,totalRespondents');
  const rows = sql('SELECT client_hash FROM submissions');
  check('only a hash of the network address is stored', rows.length === accepted.length && rows.every((y) => /^[0-9a-f]{64}$/.test(y.client_hash)));
  check('nothing was stored from refused votes', sql("SELECT COUNT(*) AS n FROM feedback WHERE body='over the limit'")[0].n === 0 && sql('SELECT COUNT(*) AS n FROM feedback')[0].n === 3);

  const log = execFileSync('node', ['scripts/export-comments.mjs', '--test', '--out', csvFile], { cwd: root }).toString();
  const csv = readFileSync(csvFile, 'utf8');
  check('private CSV export: 3 comments, Armenian intact, formulas made harmless, no text printed',
    /Saved 3 comment/.test(log) && !log.includes(PRIVATE) && csv.charCodeAt(0) === 0xfeff && csv.includes('Շատ համով էր') &&
    csv.includes('Շնորհավոր Նոր տարի՜') && csv.includes(`"'=SUM(A1)`), log);
} catch (err) {
  failed++;
  console.error('FAIL  unexpected error:', err.message, String(err.stderr ?? '').slice(-600));
} finally {
  rmSync(csvFile, { force: true });
  try {
    empty();
    check('test database emptied again', sql('SELECT COUNT(*) AS n FROM submissions')[0].n === 0);
  } catch (err) {
    failed++;
    console.error('FAIL  could not empty the test database:', err.message);
  }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
