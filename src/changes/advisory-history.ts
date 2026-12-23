import { z } from 'zod';
import type { EventInput, Ledger } from '../durable/ledger.js';
import type { PublishedAdvisory } from '../github/github.js';

const storedIds = z.object({ ids: z.array(z.string()) });
export interface AdvisoryHistory { ids: string[] | null; started: string; unchecked: string[] }

export function knownAdvisoryIds(ledger: Ledger, shift: string): string[] | null {
  const event = ledger.events(0, { shift, kind: 'advisories-known', last: true })[0];
  return event === undefined ? null : storedIds.parse(event.data).ids;
}

export function advisoryHistoryEvent(ledger: Ledger, shift: string, advisories: PublishedAdvisory[]): EventInput | undefined {
  const previous = knownAdvisoryIds(ledger, shift);
  const ids = [...new Set([...previous ?? [], ...advisories.map(advisory => advisory.ghsa_id)])];
  if (previous !== null && ids.length === previous.length) return;
  return { shift, kind: 'advisories-known', level: 'INFO',
    message: 'Published advisory ids recorded for this night.', data: { ids } };
}

export function advisoryHistory(ledger: Ledger, shift: string): AdvisoryHistory {
  const unchecked = ledger.events(0, { shift, kind: 'advisory-unchecked' })
    .map(event => z.object({ id: z.string() }).parse(event.data).id);
  return { ids: knownAdvisoryIds(ledger, shift), started: ledger.requireShift(shift).started, unchecked: [...new Set(unchecked)] };
}
