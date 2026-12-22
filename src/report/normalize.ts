import type { Card, ReportFacts } from './types.js';

export type CardFacts = Pick<ReportFacts, 'repo' | 'base' | 'mode'> & { canary?: Pick<ReportFacts['canary'], 'result'> };
interface CanaryFacts { cards: Card[]; canary?: Pick<ReportFacts['canary'], 'result'> }
const blocked = 'The canary was not confirmed rejected. Do not pull any rollback from this night.';
export function normalize<T extends CanaryFacts>(facts: T): T {
  if (facts.canary?.result === 'rejected') return facts;
  return { ...facts, cards: facts.cards.map((card) => card.outcome === 'ready'
    ? { ...card, outcome: 'not_checked', sentence: blocked } : card) };
}
export function normalizeReport(facts: ReportFacts): ReportFacts {
  const result = normalize(facts);
  return facts.canary.result === 'rejected' ? result : { ...result, sentence: blocked };
}
