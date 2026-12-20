// Build a pull request's preview: the dashboard as static files that answer
// from a recording of a real engine instead of calling one, ready to publish
// as a link a reviewer opens in the browser.
//
//   ORCHER_RECORD=$PWD/preview/recording.json pnpm exec playwright test   # record, against a seeded engine
//   node scripts/preview/build.mjs                                       # build preview/site/
//
// The site loads every file by relative path, so it works from any path it is
// served at. Its Next.js files move from `_next/` to `assets/`: hosts that
// keep names starting with `_` for themselves refuse them.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const recording = path.join(root, 'preview/recording.json');
const site = path.join(root, 'preview/site');

if (!fs.existsSync(recording)) {
  console.error(`No recording at ${path.relative(root, recording)}: record one first (see the top of this file).`);
  process.exit(1);
}

// Build in a copy of the app. Next keeps its working files in .next even when
// told to put the build elsewhere, and a dev server running from this checkout
// breaks when another build writes there. The copy shares node_modules.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'orcher-preview-'));
const skip = new Set(['node_modules', '.git', '.next', 'out', 'preview', 'test-results', 'playwright-report']);
for (const entry of fs.readdirSync(root)) {
  if (skip.has(entry) || entry.startsWith('.next')) continue;
  fs.cpSync(path.join(root, entry), path.join(work, entry), { recursive: true });
}
fs.symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), 'dir');
execFileSync('pnpm', ['exec', 'next', 'build'], {
  cwd: work,
  stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_ORCHER_PREVIEW: 'recorded' },
});
const built = path.join(work, 'out');

fs.rmSync(site, { recursive: true, force: true });
fs.cpSync(built, site, { recursive: true });
fs.renameSync(path.join(site, '_next'), path.join(site, 'assets'));
// The single page needs neither the not-found page nor the payloads Next
// fetches when it moves between pages.
for (const name of ['404.html', 'index.txt']) fs.rmSync(path.join(site, name), { force: true });

const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : [p];
  });
for (const file of files(site)) {
  if (!/\.(html|js|css)$/.test(file)) continue;
  const text = fs.readFileSync(file, 'utf8');
  const moved = text.replaceAll('_next/', 'assets/');
  if (moved !== text) fs.writeFileSync(file, moved);
}
fs.copyFileSync(recording, path.join(site, 'recording.json'));
fs.rmSync(work, { recursive: true, force: true });

const { recordedAt, responses } = JSON.parse(fs.readFileSync(recording, 'utf8'));
console.log(`preview/site: ${files(site).length} files, ${Object.keys(responses).length} recorded responses from ${recordedAt}`);
