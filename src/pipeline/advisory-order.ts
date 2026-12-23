import type { WorkItem } from '../durable/index.js';
import type { PublishedAdvisory } from '../github/github.js';
import type { Tools } from './tools.js';
import { value } from './state.js';

export function advisoryOrder(tools: Tools, item: WorkItem, advisories: readonly PublishedAdvisory[]): PublishedAdvisory[] {
  const starts = new Map<string, number>();
  for (const event of tools.durable.ledger.events(0, { item: item.key, kind: 'started' })) {
    const step = value<{ step?: string }>(event.data ?? {}).step;
    if (step) starts.set(step, (starts.get(step) ?? 0) + 1);
  }
  return advisories.toSorted((a, b) => (starts.get(a.ghsa_id) ?? 0) - (starts.get(b.ghsa_id) ?? 0));
}
