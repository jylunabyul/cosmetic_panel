import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Publish generated assets without switching/resetting the development checkout.
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(root, 'dist/pages');
const run = (bin, args, options = {}) => execFileSync(bin, args, { cwd: root, encoding: 'utf8', ...options }).trim();
const gitDir = run('git', ['rev-parse', '--absolute-git-dir']);
const temp = mkdtempSync(join(tmpdir(), 'panel-pages-'));
try {
  const env = { ...process.env, GIT_INDEX_FILE: join(temp, 'index'), GIT_WORK_TREE: dist, GIT_DIR: gitDir };
  const git = args => run('git', args, { cwd: dist, env });
  git(['read-tree', '--empty']);
  git(['add', '-A']);
  const tree = git(['write-tree']);
  const remote = run('git', ['ls-remote', 'origin', 'refs/heads/gh-pages']);
  const parents = [];
  if (remote) {
    run('git', ['fetch', 'origin', 'refs/heads/gh-pages:refs/remotes/origin/gh-pages']);
    parents.push('-p', remote.split(/\s/)[0]);
  }
  const source = run('git', ['rev-parse', '--short', 'HEAD']);
  const commit = run('git', ['commit-tree', tree, ...parents, '-m', `Publish Pages frontend from ${source}`]);
  run('git', ['push', 'origin', `${commit}:refs/heads/gh-pages`]);
  console.log('Pushed static assets to gh-pages.');
} finally { rmSync(temp, { recursive: true, force: true }); }
