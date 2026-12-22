import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

export async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) {
    if (hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}

export async function ownedRoot(root: string): Promise<boolean> {
  if (!await exists(root) || !(await lstat(root)).isDirectory()) return false;
  const marker = join(root, '.ripcord-folders');
  return await exists(marker) && (await lstat(marker)).isFile();
}

export async function prepareRoot(root: string): Promise<void> {
  if (await exists(root) && !(await lstat(root)).isDirectory()) throw new Error('Folder root must be a real directory');
  await mkdir(root, { recursive: true });
  if (await ownedRoot(root)) return;
  const marker = join(root, '.ripcord-folders');
  if (await exists(marker) || (await readdir(root)).length) {
    if (await ownedRoot(root)) return;
    throw new Error('Folder root is not owned by Ripcord');
  }
  try { await writeFile(marker, 'Ripcord disposable folders\n', { flag: 'wx' }); }
  catch (error) { if (!hasCode(error, 'EEXIST') || !await ownedRoot(root)) throw error; }
}

export function checkUrl(text: string): void {
  let url: URL;
  try { url = new URL(text); }
  catch {
    if (text.includes('://')) throw new Error('Repository URL is invalid.');
    return;
  }
  if (url.username || url.password) throw new Error('Repository URLs must not contain credentials');
}

export async function removeTemporary(path: string): Promise<void> {
  try { await rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 25 }); }
  catch { process.emitWarning('Temporary Git state could not be removed; startup recovery will retry.', { code: 'RIPCORD_CLEANUP' }); }
}

export async function retryBusy<T>(operation: () => Promise<T>, timeoutMs = 30_000): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    try { return await operation(); }
    catch (error) {
      if (!['EBUSY', 'EPERM', 'EACCES'].some(code => hasCode(error, code)) || performance.now() >= deadline) throw error;
      await delay(25);
    }
  }
}

export async function finishClone(source: string, destination: string): Promise<void> {
  await retryBusy(async () => {
    try { await rename(source, destination); }
    catch (error) { if (!await exists(destination)) throw error; }
  }, 10_000);
}
