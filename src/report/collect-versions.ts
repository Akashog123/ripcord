import { readFileSync } from 'node:fs';
import type { DurableEvent } from '../durable/ledger.js';
import { version } from '../version.js';
import { object } from './collect-journal.js';

function installedVersion(name: string): string | undefined {
  try {
    const file = new URL('../package.json', import.meta.resolve(name));
    const metadata = object(JSON.parse(readFileSync(file, 'utf8')) as unknown);
    return metadata.name === name && typeof metadata.version === 'string' ? metadata.version : undefined;
  } catch {
    return undefined;
  }
}
export function collectedVersions(events: DurableEvent[], ripcord = version): Record<string, string> {
  const versions: Record<string, string> = { Node: process.versions.node, Ripcord: ripcord };
  for (const name of ['@future-agi/omega-core', '@future-agi/omega-sdk']) {
    const installed = installedVersion(name);
    if (installed) versions[name] = installed;
  }
  const recorded = events.findLast(event => typeof object(event.data).tirionVersion === 'string');
  const tirion = object(recorded?.data).tirionVersion;
  if (typeof tirion === 'string' && tirion.trim()) versions.Tirion = tirion;
  return versions;
}
