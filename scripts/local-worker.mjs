// Starts the voting Worker on this computer with a local D1 database (no Cloudflare account needed).
//
//   node scripts/local-worker.mjs                 keeps data in .wrangler/dev-state between runs
//   node scripts/local-worker.mjs --fresh         starts from an empty database
//   node scripts/local-worker.mjs --state DIR     uses another local database folder
//   Tests also use --port, --rate (votes per hour per network) and --voting-open false.
//
// The database tables are created (or updated) automatically before the Worker starts.
// All values below are for local development only; production settings live in worker/wrangler.jsonc
// and the real IP_HASH_SALT is set with `wrangler secret put`.
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const state = path.resolve(root, option('--state', '.wrangler/dev-state'));
const port = option('--port', '8787');
const rate = option('--rate', '30');
const origins = option('--origins', 'http://localhost:4321,http://localhost:4322');
const votingOpen = option('--voting-open', 'true');
const wrangler = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
const config = path.join(root, 'worker', 'wrangler.jsonc');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' };

if (args.includes('--fresh')) rmSync(state, { recursive: true, force: true });

const migrate = spawnSync(
  wrangler,
  ['d1', 'migrations', 'apply', 'mbc-votes', '--local', '--persist-to', state, '--config', config],
  { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] },
);
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

const dev = spawn(
  wrangler,
  [
    'dev',
    '--config', config,
    '--local',
    '--persist-to', state,
    '--port', port,
    '--show-interactive-dev-session=false',
    '--var', `ALLOWED_ORIGINS:${origins}`,
    '--var', 'IP_HASH_SALT:local-development-only-not-a-secret',
    '--var', `RATE_LIMIT_PER_HOUR:${rate}`,
    '--var', `VOTING_OPEN:${votingOpen}`,
  ],
  { cwd: root, env, stdio: 'inherit' },
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => dev.kill(signal));
dev.on('exit', (code) => process.exit(code ?? 0));
