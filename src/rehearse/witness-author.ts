import type { Change } from '../changes/history.js';
import type { Hub } from '../git/hub.js';
import type { Baseline, Difference } from './baseline.js';
import { testKey } from './events.js';
import { blame, readVersion, type BlameLine } from './git-data.js';
import { splitTests, type TestParts } from './test-blocks.js';
import type { Damage } from './witness.js';

interface FileHistory { lines: BlameLine[]; parts: TestParts }

function authorOf(difference: Difference, file: FileHistory, baseline: Baseline,
  order: Map<string, number>, ancestors: Set<string>): Damage {
  const line = baseline.files.find(entry => entry.file === difference.file)?.tests
    .find(test => testKey(test) === difference.key)?.line;
  if (line === undefined || line === null) return { ...difference, age: 'older', commit: null, title: null };
  const block = file.parts.blocks.findLast(entry => entry.line <= line);
  const end = block ? block.line + block.text.trimEnd().split('\n').length - 1 : line;
  const candidates = file.lines.filter(entry => entry.line >= (block?.line ?? line) && entry.line <= end);
  candidates.sort((a, b) => (order.get(a.commit) ?? Infinity) - (order.get(b.commit) ?? Infinity));
  const newest = candidates[0];
  return { ...difference, age: newest && !ancestors.has(newest.commit) ? 'later' : 'older',
    commit: newest?.commit ?? null, title: newest?.title ?? null };
}

export async function attributeDamage(differences: readonly Difference[], options: {
  hub: Hub; base: string; change: Change; baseline: Baseline;
}): Promise<Damage[]> {
  if (!differences.length) return [];
  const { hub, base, change, baseline } = options;
  const history = (await hub.git.run(['rev-list', '--topo-order', base])).trim().split('\n');
  const order = new Map(history.map((commit, index) => [commit, index]));
  const ancestors = new Set((await hub.git.run(['rev-list', change.commit])).trim().split('\n'));
  const files = new Map<string, FileHistory>();
  const result: Damage[] = [];
  for (const difference of differences) {
    let file = files.get(difference.file);
    if (!file) {
      file = { lines: await blame(hub, base, difference.file), parts: splitTests(await readVersion(hub, base, difference.file) ?? '') };
      files.set(difference.file, file);
    }
    result.push(authorOf(difference, file, baseline, order, ancestors));
  }
  return result;
}
