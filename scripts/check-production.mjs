// Owner-only check of the REAL voting Worker and database. Writes nothing, ever.
//   npm run check:production        (needs `npx wrangler login` first)
//
// Reports whether voting is open or closed, how many votes are stored, and checks that no public
// address gives away private comments. Its one test request uses a made-up event name, which the
// Worker always refuses (403 while closed, 400 while open), so nothing can be stored.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://mbc-votes.marinas-baking-corner.workers.dev';
const SITE = 'https://ms-98.github.io';
const awards = JSON.parse(readFileSync(path.join(root, 'src/data/awards.json'), 'utf8'));
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `\n      ${detail}` : ''}`);
};
const query = (sql) =>
  JSON.parse(
    execFileSync(
      path.join(root, 'node_modules/.bin/wrangler'),
      ['d1', 'execute', 'mbc-votes', '--remote', '--env', '', '--config', 'worker/wrangler.jsonc', '--json', '--command',
        sql],
      { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] },
    ).toString(),
  )[0].results[0];
const rows = () =>
  query('SELECT (SELECT COUNT(*) FROM submissions) AS votes, (SELECT COUNT(*) FROM choices) AS answers, (SELECT COUNT(*) FROM feedback) AS comments');

try {
  const before = rows();
  const res = await fetch(`${API}/api/results`, { headers: { Origin: SITE } });
  const r = await res.json();
  check('results: totals only, never cached, readable by the website',
    res.status === 200 && Object.keys(r).sort().join() === 'eventId,questions,totalRespondents' &&
    res.headers.get('cache-control') === 'no-store' && res.headers.get('access-control-allow-origin') === SITE, JSON.stringify(r));
  check(`the Worker uses the same event as the website (${awards.eventId})`, r.eventId === awards.eventId, r.eventId);
  check('the public total matches the database', r.totalRespondents === before.votes, `${r.totalRespondents} vs ${before.votes}`);

  const probe = { id: crypto.randomUUID(), eventId: 'check-only-never-stored', lang: 'en', answers: {}, comments: {}, website: '' };
  const p = await fetch(`${API}/api/votes`, { method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' }, body: JSON.stringify(probe) });
  const code = (await p.json()).error;
  const state = p.status === 403 && code === 'voting_closed' ? 'CLOSED' : p.status === 400 && code === 'wrong_event' ? 'OPEN' : `unexpected (${p.status} ${code})`;
  check(`voting on the Worker is ${state}`, state === 'CLOSED' || state === 'OPEN');

  const foreign = await fetch(`${API}/api/results`, { headers: { Origin: 'https://example.com' } });
  check('other websites get no access', !foreign.headers.get('access-control-allow-origin'));
  const paths = ['/', '/api/feedback', '/api/comments', '/api/export', '/api/submissions'];
  const codes = await Promise.all(paths.map(async (x) => (await fetch(API + x)).status));
  check('no public address for comments or anything else (all 404)', codes.every((c) => c === 404), codes.join());

  const after = rows();
  check('nothing was written by this check', query(`SELECT COUNT(*) AS n FROM submissions WHERE id = '${probe.id}'`).n === 0);
  console.log(`\nVoting: ${state}. Stored: ${after.votes} vote(s), ${after.answers} answer(s), ${after.comments} comment(s).`);
} catch (err) {
  failed++;
  console.error('FAIL  could not check:', err.message, '\n      Logged in? Try: npx wrangler whoami');
}
process.exit(failed ? 1 : 0);
