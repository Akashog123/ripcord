import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { program } from './program.js';
import { version } from '../version.js';

export interface ProgramVersions { ripcord: string; node: string; commit: string | null; omega: Record<string, string> }
const metadata = z.object({ name: z.string().startsWith('@future-agi/'), version: z.string().min(1) });
async function omegaVersions(scope: string): Promise<Record<string, string>> {
  const versions: Record<string, string> = {};
  const entries = await readdir(scope, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    try {
      const parsed = metadata.parse(JSON.parse(await readFile(join(scope, entry.name, 'package.json'), 'utf8')) as unknown);
      versions[parsed.name] = parsed.version;
    } catch { continue; }
  }
  return versions;
}
function installedScope(): string | undefined {
  try { return dirname(dirname(dirname(fileURLToPath(import.meta.resolve('@future-agi/omega-core'))))); }
  catch { return undefined; }
}
export async function programVersions(cwd = import.meta.dirname, scope = installedScope(), env = process.env): Promise<ProgramVersions> {
  let commit: string | null;
  try {
    const head = (await program('git', ['rev-parse', 'HEAD'], cwd, env)).trim();
    commit = /^(?:[a-f\d]{40}|[a-f\d]{64})$/u.test(head) ? head : null;
  } catch { commit = null; }
  return { ripcord: version, node: process.versions.node, commit, omega: scope === undefined ? {} : await omegaVersions(scope).catch(() => ({})) };
}
