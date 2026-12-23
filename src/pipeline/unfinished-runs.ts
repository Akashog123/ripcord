import { Unavailable } from '../durable/index.js';
import type { Tools } from './tools.js';

export class UnfinishedTirion extends Unavailable {}
export function unfinishedTirion(tools: Tools, item: string, reason?: string): UnfinishedTirion | undefined {
  const runs = tools.durable.ledger.events(0, { item, kind: 'tirion-unfinished' }).filter(event => {
    const data = event.data;
    return data !== null && typeof data === 'object' && !Array.isArray(data) && typeof data.micros === 'number' && data.micros > 0;
  });
  if (runs.length < 3) return undefined;
  const prefix = 'Tirion broke off 3 times on this change';
  const detail = reason ?? runs.at(-1)?.message ?? 'no result was stored';
  return new UnfinishedTirion(detail.startsWith(prefix) ? detail : `${prefix}: ${detail}`);
}
