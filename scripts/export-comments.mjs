// Owner-only export of the private comments to a spreadsheet file (CSV).
//
//   npm run export:comments            from the live database (needs `npx wrangler login` first)
//   npm run export:comments:local      from the local development database
//   npm run export:comments -- --test  from the separate Cloudflare test database
//
// Options: --local, --state DIR (local database folder, default .wrangler/dev-state),
//          --event ID (an earlier event, e.g. nor-tari-2027; default: the eventId in awards.json),
//          --out FILE (default private/comments-<date>-<time>.csv).
//
// The file is written to the git-ignored private/ folder. It is UTF-8 with a byte-order mark,
// so Excel and Numbers show Armenian letters correctly, and any cell that starts with
// = + - @ (or a tab / line break) is prefixed with ' so a spreadsheet never runs it as a formula.
// Comment text is never printed to the terminal.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const local = args.includes('--local');
const test = !local && args.includes('--test');

const awards = JSON.parse(readFileSync(path.join(root, 'src/data/awards.json'), 'utf8'));
const sweetOrder = new Map(awards.sweets.map((s, i) => [s.id, i]));
const sweetName = (id) =>
  id === 'general' ? 'Anything else?' : (awards.sweets.find((s) => s.id === id)?.name.en ?? `(removed sweet: ${id})`);

const eventId = option('--event', awards.eventId);
if (!/^[A-Za-z0-9_-]+$/.test(eventId)) {
  console.error(`Not a valid event id: ${eventId}`);
  process.exit(1);
}
const sql = `SELECT s.id AS submission, s.created_at AS created, s.lang AS lang, f.sweet_id AS sweet, f.body AS body
  FROM feedback f JOIN submissions s ON s.id = f.submission_id
  WHERE s.event_id = '${eventId}'`;

const wrangler = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
const target = local
  ? ['--local', '--persist-to', path.resolve(root, option('--state', '.wrangler/dev-state'))]
  : ['--remote', '--env', test ? 'test' : ''];

let output;
try {
  output = execFileSync(
    wrangler,
    ['d1', 'execute', test ? 'mbc-votes-test' : 'mbc-votes', ...target, '--config', path.join(root, 'worker/wrangler.jsonc'), '--json', '--command', sql],
    { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
  ).toString('utf8');
} catch (err) {
  console.error('Could not read the database.');
  if (!local) console.error('For the live database, log in first with:  npx wrangler login');
  console.error(String(err.stderr ?? err.message).trim().split('\n').slice(-5).join('\n'));
  process.exit(1);
}

const rows = JSON.parse(output)[0]?.results ?? [];
rows.sort(
  (a, b) =>
    a.created - b.created ||
    a.submission.localeCompare(b.submission) ||
    (sweetOrder.get(a.sweet) ?? 1e9) - (sweetOrder.get(b.sweet) ?? 1e9),
);

/** One CSV cell: formula-safe, quoted, with inner quotes doubled. */
function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

const header = ['Submitted (UTC)', 'Language', 'Sweet', 'Comment', 'Vote (same code = same guest)'];
const guestCodes = new Map();
const lines = [header, ...rows.map((r) => {
  if (!guestCodes.has(r.submission)) guestCodes.set(r.submission, `G${String(guestCodes.size + 1).padStart(3, '0')}`);
  return [
    new Date(r.created * 1000).toISOString().replace('T', ' ').slice(0, 16),
    r.lang === 'hy' ? 'Armenian' : 'English',
    sweetName(r.sweet),
    r.body,
    guestCodes.get(r.submission),
  ];
})].map((cells) => cells.map(csvCell).join(','));

const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
const out = path.resolve(root, option('--out', `private/${test ? 'TEST-' : ''}comments-${stamp}.csv`));
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `﻿${lines.join('\r\n')}\r\n`, { encoding: 'utf8', mode: 0o600 });

console.log(`Saved ${rows.length} comment(s) from ${guestCodes.size} guest(s) for ${eventId} to ${path.relative(root, out)}`);
if (!path.relative(root, out).startsWith('private')) {
  console.log('Note: this file is outside the private/ folder. Do not add it to git.');
}
