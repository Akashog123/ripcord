import { lstat, readdir, rm, rmdir, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { Git } from './git.js';
import { retryBusy } from './hub-files.js';

async function directoryEntries(path: string) {
  try {
    const stat = await retryBusy(() => lstat(path));
    if (stat.isSymbolicLink() || !stat.isDirectory()) return [];
    return await retryBusy(() => readdir(path, { withFileTypes: true }));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function removeLocks(path: string, recursive: boolean, deleted: string[], registration = false): Promise<void> {
  for (const entry of await directoryEntries(path)) {
    const child = join(path, entry.name);
    const stat = await retryBusy(() => lstat(child));
    if (stat.isSymbolicLink()) continue;
    if (stat.isFile() && (entry.name.endsWith('.lock') || (registration && entry.name === 'locked'))) {
      await retryBusy(() => rm(child));
      deleted.push(child);
    } else if (recursive && stat.isDirectory()) {
      await removeLocks(child, true, deleted);
    }
  }
}

async function removeTree(path: string): Promise<void> {
  const stat = await retryBusy(() => lstat(path));
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    await retryBusy(() => unlink(path));
    return;
  }
  for (const entry of await retryBusy(() => readdir(path))) await removeTree(join(path, entry));
  await retryBusy(() => rmdir(path));
}

async function removeDirectories(path: string, prefix: string, suffix: RegExp, deleted: string[], index = false): Promise<void> {
  for (const entry of await directoryEntries(path)) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix) || !suffix.test(entry.name.slice(prefix.length))) continue;
    const child = join(path, entry.name);
    const stat = await retryBusy(() => lstat(child));
    if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
    // Older indexes have no marker, but must contain actual index state rather than just a matching name.
    const files = await directoryEntries(child);
    if (index && files.length === 0) {
      await retryBusy(() => rmdir(child));
      deleted.push(child);
      continue;
    }
    if (index && !files.some(file => file.isFile()
      && ['.ripcord-index', 'index', 'index.lock'].includes(file.name))) continue;
    await removeTree(child);
    deleted.push(child);
  }
}

async function containsLinks(path: string): Promise<boolean> {
  let stat;
  try { stat = await retryBusy(() => lstat(path)); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
  if (stat.isSymbolicLink()) return true;
  if (!stat.isDirectory()) return false;
  for (const name of await retryBusy(() => readdir(path))) if (await containsLinks(join(path, name))) return true;
  return false;
}

export async function pruneWorktrees(git: Git, path: string): Promise<string[]> {
  // Git's recursive registration cleanup can follow Windows junctions, even when our own walk does not.
  if (await containsLinks(join(path, 'worktrees'))) return ['Worktree prune skipped because a registration contains a link.'];
  await git.run(['worktree', 'prune', '--expire', 'now']);
  return [];
}

export async function recoverHub(path: string): Promise<string[]> {
  const stat = await retryBusy(() => lstat(path));
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Hub must be a real directory');
  const deleted: string[] = [];
  await removeLocks(path, false, deleted);
  await removeLocks(join(path, 'refs'), true, deleted);
  await removeLocks(join(path, 'worktrees'), false, deleted);
  for (const entry of await directoryEntries(join(path, 'worktrees'))) {
    await removeLocks(join(path, 'worktrees', entry.name), true, deleted, true);
  }
  await removeDirectories(path, 'ripcord-index-', /^[A-Za-z\d]{6}$/u, deleted, true);
  await removeDirectories(dirname(path), `${basename(path)}-clone-`, /^[a-f\d]{16}$/u, deleted);
  return deleted;
}
