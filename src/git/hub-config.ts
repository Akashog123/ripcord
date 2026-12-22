import { randomBytes } from 'node:crypto';
import { lstat, open, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Git } from './git.js';
import { exists, removeTemporary, retryBusy } from './hub-files.js';
import { checkConfig } from './snapshot-safety.js';

function validateBackup(config: Buffer, path: string): void {
  let section = '';
  let bare = false;
  let origin = false;
  for (const line of config.toString('utf8').split(/\r?\n/u)) {
    const header = /^\s*\[([^\]]+)\]/u.exec(line);
    if (header) {
      section = (header[1] ?? '').trim().toLowerCase();
      origin ||= section === 'remote "origin"';
    } else if (section === 'core' && /^\s*bare\s*=/iu.test(line)) {
      bare = /^\s*bare\s*=\s*true\s*(?:[#;].*)?$/iu.test(line);
    }
  }
  if (!bare || !origin) throw new Error(`Invalid hub configuration backup. Delete ${path} and ${path}.config, then clone again.`);
}

async function backupBytes(path: string): Promise<Buffer> {
  if (!(await lstat(`${path}.config`)).isFile()) throw new Error(`Hub configuration backup must be a real file. Delete ${path} and ${path}.config.`);
  const bytes = await readFile(`${path}.config`);
  validateBackup(bytes, path);
  return bytes;
}

async function atomicConfig(destination: string, bytes: Buffer): Promise<void> {
  const temporary = `${destination}-${randomBytes(8).toString('hex')}.tmp`;
  try {
    const file = await open(temporary, 'wx');
    try { await file.writeFile(bytes); await file.sync(); }
    finally { await file.close(); }
    await retryBusy(() => rename(temporary, destination));
  } finally { await removeTemporary(temporary); }
}

export async function saveConfig(git: Git, path: string): Promise<void> {
  if (await exists(`${path}.config`)) { await backupBytes(path); return; }
  await checkConfig(git, true);
  const config = await readFile(join(path, 'config'));
  validateBackup(config, path);
  await atomicConfig(`${path}.config`, config);
}

export async function recoverConfig(path: string): Promise<string[]> {
  const backup = await backupBytes(path);
  const notes: string[] = [];
  const worktree = join(path, 'config.worktree');
  if (await exists(worktree)) {
    await retryBusy(() => rm(worktree));
    notes.push(worktree);
  }
  if (!backup.equals(await readFile(join(path, 'config')))) {
    await atomicConfig(join(path, 'config'), backup);
    notes.push('Shared Git configuration restored from backup.');
  }
  return notes;
}
