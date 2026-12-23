import { humanReason } from './attempt-reason.js';
import type { Card, ReportFacts } from './types.js';

export type CardFacts = Pick<ReportFacts, 'repo' | 'base' | 'mode' | 'utcOffsetMinutes'> & { ended?: string | null } & { canary?: Pick<ReportFacts['canary'], 'result'>; cards?: Card[]; pendingCards?: Card[]; changes?: ReportFacts['changes'] };
interface CanaryFacts { cards: Card[]; canary?: Pick<ReportFacts['canary'], 'result'> }
const blocked = 'The canary was not confirmed rejected. Do not pull any rollback from this night.';
export function normalize<T extends CanaryFacts>(facts: T): T {
  return { ...facts, cards: facts.cards.map((card) => card.outcome === 'ready' && facts.canary?.result !== 'rejected'
    ? { ...card, outcome: 'not_checked', sentence: blocked } : { ...card, sentence: humanReason(card.sentence) }) };
}
export function normalizeReport(facts: ReportFacts): ReportFacts {
  const result = normalize(facts);
  return facts.canary.result === 'rejected' ? result : { ...result, sentence: blocked };
}
