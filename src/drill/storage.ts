import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicJson } from './fixture.js';

const marker = 'DRILL created by Ripcord\n';
export function drillPath(cwd: string): string {
  const root = resolve(cwd, '.ripcord', 'drill');
  if (root.split(sep).some(part => part.toLowerCase() === 'runs')) throw new Error('DRILL refuses to write to runs; choose another working folder.');
  return root;
}
export async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}
export async function plainDirectory(path: string): Promise<void> {
  if (await exists(path)) {
    const entry = await lstat(path);
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('DRILL folders must be directories, not links.');
  } else await mkdir(path);
}
async function owned(path: string): Promise<boolean> {
  const entry = await lstat(path);
  if (!entry.isDirectory() || entry.isSymbolicLink()) return false;
  const file = join(path, '.ripcord-drill');
  if (!await exists(file) || !(await lstat(file)).isFile() || (await lstat(file)).isSymbolicLink()) return false;
  return await readFile(file, 'utf8') === marker;
}
export async function selectDrill(base: string, fresh: boolean): Promise<string> {
  const pointer = join(base, 'active.json');
  if (!fresh && await exists(pointer)) {
    const value: unknown = JSON.parse(await readFile(pointer, 'utf8'));
    if (typeof value !== 'string' || !/^\d{13}-[a-f\d-]{36}$/u.test(value)) throw new Error('DRILL active folder is invalid; use --fresh.');
    const path = join(base, value);
    if (!await owned(path)) throw new Error('DRILL active folder has no ownership marker; use --fresh.');
    if (!await exists(join(path, '.finished'))) return path;
  }
  const id = `${String(Date.now())}-${randomUUID()}`;
  const path = join(base, id);
  await mkdir(path);
  await writeFile(join(path, '.ripcord-drill'), marker, { flag: 'wx' });
  await atomicJson(pointer, id);
  await prune(base, id);
  return path;
}
async function prune(base: string, current: string): Promise<void> {
  const names: string[] = [];
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (entry.isDirectory() && /^\d{13}-[a-f\d-]{36}$/u.test(entry.name) && await owned(join(base, entry.name))) names.push(entry.name);
  }
  const keep = new Set([current, ...names.filter(name => name !== current).sort((a, b) => b.localeCompare(a)).slice(0, 1)]);
  for (const name of names) if (!keep.has(name)) await rm(join(base, name), { recursive: true });
}
export async function resetUnbuilt(root: string): Promise<void> {
  if (!await owned(root)) throw new Error('DRILL will not reset an unmarked folder.');
  for (const name of ['repository', 'remote.git']) await rm(join(root, name), { recursive: true, force: true });
}
