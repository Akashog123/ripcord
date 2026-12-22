import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Verdict } from '../durable/errors.js';

export async function testPath(root: string, file: string): Promise<string> {
  const path = resolve(root, file);
  const local = relative(resolve(root), path);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith(`..${sep}`)) {
    throw new Verdict({ reason: 'Test file leaves its folder', file });
  }
  let current = resolve(root);
  for (const part of local.split(sep)) {
    current = join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) throw new Verdict({ reason: 'this test file is a link', file });
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
    }
  }
  return path;
}

export async function readTestFile(root: string, file: string): Promise<string | null> {
  const path = await testPath(root, file);
  try { return await readFile(path, 'utf8'); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function putTestFile(root: string, file: string, content: string | null): Promise<void> {
  const path = await testPath(root, file);
  if (content === null) { await rm(path, { force: true }); return; }
  await mkdir(dirname(path), { recursive: true });
  await testPath(root, file);
  await writeFile(path, content);
}
