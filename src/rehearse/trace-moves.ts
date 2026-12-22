import { extname } from 'node:path';
import type { Change } from '../changes/history.js';
import type { Hub } from '../git/hub.js';
import { blame, introduced, normalized, origin, readVersion } from './git-data.js';

async function missingAdditions(hub: Hub, base: string, change: Change, names: Map<string, string | null>): Promise<string[]> {
  const present = new Set<string>();
  for (const file of names.values()) {
    if (file) for (const line of (await readVersion(hub, base, file) ?? '').split('\n')) present.add(normalized(line));
  }
  const needles = new Set<string>();
  for (const file of change.files.source) {
    const changed = await blame(hub, change.commit, file);
    const own = introduced(await blame(hub, change.parent, file), changed);
    for (const line of changed) {
      if (own.has(origin(line)) && line.text.trim().length >= 25 && !present.has(normalized(line.text))) needles.add(line.text.trim());
    }
  }
  return [...needles];
}

export async function movedSource(hub: Hub, base: string, change: Change, names: Map<string, string | null>): Promise<string[]> {
  const extensions = [...new Set(change.files.source.map(file => extname(file)).filter(Boolean))];
  const found = new Set<string>();
  const values = await missingAdditions(hub, base, change, names);
  for (let index = 0; index < values.length; index += 16) {
    const output = await hub.git.run(['grep', '-l', '-z', '-F', ...values.slice(index, index + 16).flatMap(line => ['-e', line]),
      base, '--', ...extensions.map(extension => `*${extension}`)], { allowExitCodes: [1] });
    for (const entry of output.split('\0').filter(Boolean)) {
      const file = entry.slice(base.length + 1);
      if (![...names.values()].includes(file) && !/(?:^|\/)(?:tests?|docs?|node_modules)\//u.test(file)) found.add(file);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}
