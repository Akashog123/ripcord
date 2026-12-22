import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach } from 'vitest';
import { createGit, type Git } from '../src/git/git.js';
import { rawOutput } from '../src/process/run-process.js';

const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

export async function temporary(): Promise<string> {
  const root = resolve('.ripcord', 'test-tmp');
  await mkdir(root, { recursive: true });
  const folder = await mkdtemp(join(root, 'rip-'));
  folders.push(folder);
  return folder;
}

export const author = { name: 'Ripcord Test', email: 'test@example.invalid' };
export async function commit(git: Git, message = 'fixture'): Promise<string> {
  await git.run(['add', '--all']);
  await git.run(['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '-m', message]);
  return git.resolveCommit('HEAD');
}

export async function repository(path: string): Promise<{ git: Git; sha: string }> {
  await mkdir(path, { recursive: true });
  const git = createGit({ gitDir: join(path, '.git'), workTree: path, redact: rawOutput });
  await git.run(['init', '--initial-branch=main']);
  await writeFile(join(path, 'tracked.txt'), 'initial\n');
  await writeFile(join(path, 'removed.txt'), 'remove me\n');
  return { git, sha: await commit(git) };
}
