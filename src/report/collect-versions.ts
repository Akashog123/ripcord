import type { DurableEvent } from '../durable/ledger.js';
import { object } from './collect-journal.js';

function recordedVersions(events: DurableEvent[]): { [key: string]: unknown } {
  return object(object(events.find(event => event.kind === 'program-start')?.data).versions);
}
function versionText(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : 'unknown';
}
export function collectedProgram(events: DurableEvent[]): { version: string; commit: string | null } {
  const recorded = recordedVersions(events);
  return { version: versionText(recorded.ripcord), commit: typeof recorded.commit === 'string' ? recorded.commit : null };
}
export function collectedVersions(events: DurableEvent[]): Record<string, string> {
  const recorded = recordedVersions(events);
  const versions: Record<string, string> = { Node: versionText(recorded.node), Ripcord: versionText(recorded.ripcord),
    '@future-agi/omega-core': 'unknown', '@future-agi/omega-sdk': 'unknown' };
  for (const [name, version] of Object.entries(object(recorded.omega))) versions[name] = versionText(version);
  const start = events.findLast(event => event.kind === 'program-start' && typeof object(event.data).tirionVersion === 'string');
  const tirion = object(start?.data).tirionVersion;
  if (typeof tirion === 'string' && tirion.trim()) versions.Tirion = tirion;
  return versions;
}
