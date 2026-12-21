// Owner-only full backup of the live voting database (votes AND private comments) as SQL.
//   npm run backup:db        (needs `npx wrangler login` first)
// Written to the git-ignored private/ folder. Keep the file private: it contains every comment.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
const day = new Date().toISOString().slice(0, 10);
const out = path.join('private', `votes-backup-${day}.sql`);
mkdirSync(path.join(root, 'private'), { recursive: true });
execFileSync(
  wrangler,
  ['d1', 'export', 'mbc-votes', '--remote', '--env', '', '--config', 'worker/wrangler.jsonc', '--output', out],
  { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: 'inherit' },
);
console.log(`Backup saved to ${out}`);
