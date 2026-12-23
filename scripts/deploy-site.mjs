// Build the static site and deploy it to Vercel (production, or a preview with --preview).
//
//   npm run deploy:site                                   # findings flag OFF (default)
//   npm run deploy:preview                                # preview URL only; production is untouched
//   NEXT_PUBLIC_SHOW_FINDINGS=true npm run deploy:site    # findings ON
//
// Needs `npx vercel login` once. The Vercel project is linked inside a temp
// folder OUTSIDE the repo, and any env file the CLI pulls there (it holds a
// short-lived token) is deleted before upload. Nothing is written into the repo.
// Only apps/web/out is uploaded: no source, no notes, no keys.
// Project name: PINLOCK_VERCEL_PROJECT (default "pinlock").

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const out = join(root, 'apps', 'web', 'out');
const project = process.env.PINLOCK_VERCEL_PROJECT || 'pinlock';
const showFindings = process.env.NEXT_PUBLIC_SHOW_FINDINGS === 'true';
const VERCEL = ['--yes', 'vercel@69.5.1'];
const preview = process.argv.includes('--preview');

// Files the Vercel CLI may create; none of them may end up in the repo.
const repoGuards = ['.vercel', '.env.local', 'apps/web/.vercel', 'apps/web/.env.local', 'apps/web/out/.vercel', 'apps/web/out/.env.local'];
const before = new Set(repoGuards.filter((p) => existsSync(join(root, p))));

function run(cmd, args, cwd) {
  console.log(`\n$ ${cmd} ${args.join(' ')}   (in ${cwd})`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32', env: process.env });
  if (r.status !== 0) throw new Error(`${cmd} ${args[0] ?? ''} exited with ${r.status}`);
}

let tmp;
try {
  console.log(`deploy:site  project "${project}" · ${preview ? 'PREVIEW (production untouched)' : 'production'} · findings ${showFindings ? 'ON' : 'OFF'}`);
  run('npm', ['run', 'web:build'], root);
  if (!existsSync(join(out, 'index.html'))) throw new Error('apps/web/out/index.html missing after build');

  tmp = mkdtempSync(join(tmpdir(), 'pinlock-site-'));
  cpSync(out, tmp, { recursive: true });
  run('npx', [...VERCEL, 'link', '--yes', '--project', project], tmp);

  // Remove anything the link step added besides the link itself (env files with a token, .gitignore).
  for (const f of readdirSync(tmp)) if (f.startsWith('.env') || f === '.gitignore') rmSync(join(tmp, f), { force: true });
  const leftovers = readdirSync(tmp).filter((f) => f.startsWith('.env'));
  if (leftovers.length) throw new Error(`refusing to upload env files: ${leftovers.join(', ')}`);

  run('npx', [...VERCEL, 'deploy', ...(preview ? [] : ['--prod']), '--yes'], tmp);
} finally {
  // Windows can hold the folder briefly after the CLI exits: retry, and never let cleanup skip the repo check.
  if (tmp) {
    try { await rm(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); }
    catch (e) { console.error(`\nCould not remove ${tmp} (${e.code ?? e}); it holds only the built site and the project link. Delete it by hand.`); }
  }
  const added = repoGuards.filter((p) => existsSync(join(root, p)) && !before.has(p));
  if (added.length) {
    for (const p of added) rmSync(join(root, p), { recursive: true, force: true });
    console.error(`\nRemoved files the Vercel CLI wrote into the repo: ${added.join(', ')}`);
    process.exitCode = 1;
  }
}
