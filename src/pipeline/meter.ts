import type { Crew } from '../crew/types.js';
import { crewCapReason } from '../durable/crew-cap.js';
import { OmegaSpendBudgetExceededError } from '@future-agi/omega-core';
import { BudgetExceeded, CrewCallBudgetRefused, Verdict } from '../durable/index.js';
import type { Tools } from './tools.js';

// Omega reserves one input token per request byte, including both diffs and accumulated tool answers, not just the few cents billed.
export const CREW_CAP_MICROS = 1_000_000;
export const TIRION_CAP_MICROS = 1_500_000;

const queues = new WeakMap<Crew, Promise<unknown>>();
interface AttemptReservation { crew: string[]; tirion: string[]; all: string[] }
const attempts = new WeakMap<Tools['durable']['ledger'], Map<string, AttemptReservation>>();
function pool(tools: Tools, item: string): AttemptReservation | undefined { return attempts.get(tools.durable.ledger)?.get(item); }
export function tirionReservation(tools: Pick<Tools, 'config'>): number {
  const budget = Math.floor(tools.config.maxUsdBudget * 1_000_000);
  return Math.min(TIRION_CAP_MICROS, Math.ceil(budget / (Math.max(2, tools.config.workers * tools.config.maxAttemptsPerChange) * 2)), Math.floor((budget - 3 * crewReservation(tools)) / 2));
}
export function attemptReservation(tools: Pick<Tools, 'config'>): number {
  return 3 * crewReservation(tools) + 2 * tirionReservation(tools);
}
export function beginAttemptReservation(tools: Tools, item: string, attempt: number): () => void {
  const ledger = tools.durable.ledger;
  const slots: AttemptReservation = { crew: [], tirion: [], all: [] };
  const active = attempts.get(ledger) ?? new Map<string, AttemptReservation>();
  attempts.set(ledger, active);
  try {
    for (const source of ['crew', 'tirion'] as const) for (let slot = 0; slot < (source === 'crew' ? 3 : 2); slot++) {
      const id = `${item}/attempt-${String(attempt)}/${source}-${tools.randomId()}`;
      ledger.reserve({ id, item, source: source === 'crew' ? 'omega' : source,
        capMicros: source === 'crew' ? crewReservation(tools) : tirionReservation(tools),
        budgetMicros: Math.floor(tools.config.maxUsdBudget * 1_000_000) });
      slots[source].push(id); slots.all.push(id);
    }
  } catch (error) { releaseReservation(tools, item, slots); throw error; }
  active.set(item, slots);
  return () => { releaseReservation(tools, item, slots); };
}
function releaseReservation(tools: Tools, item: string, slots: AttemptReservation): void {
  if (pool(tools, item) === slots) attempts.get(tools.durable.ledger)?.delete(item);
  for (const id of slots.all) {
    const reservation = tools.durable.ledger.reservations(item, id)[0];
    if (reservation?.settled === null) tools.durable.ledger.settle(id,
      slots.crew.includes(id) || slots.tirion.includes(id) ? 0 : reservation.reserved);
  }
}
export async function withAttemptReservation<T>(tools: Tools, item: string, attempt: number, run: () => Promise<T>): Promise<T> {
  const credit = pool(tools, item);
  const release = credit ? () => { releaseReservation(tools, item, credit); } : beginAttemptReservation(tools, item, attempt);
  try { return await run(); }
  finally { release(); }
}
function claim(tools: Tools, item: string, id: string): void {
  tools.durable.ledger.appendEvent({ shift: tools.durable.ledger.requireItem(item).shift, item, level: 'INFO', kind: 'attempt-credit-used',
    message: 'Attempt reservation assigned to a call.', data: { reservation: id } });
}
export function takeTirionReservation(tools: Tools, item: string, requested: string): { id: string; cap: number } {
  const credit = pool(tools, item);
  if (!credit) return { id: requested, cap: reserveTirion(tools, item, requested) };
  const id = credit.tirion.shift();
  if (!id) return { id: requested, cap: reserveTirion(tools, item, requested) };
  claim(tools, item, id);
  return { id, cap: tirionReservation(tools) };
}
export function releaseUnusedAttemptReservations(tools: Tools, shift: string): void {
  const ledger = tools.durable.ledger;
  const used = new Set(ledger.events(0, { kind: 'attempt-credit-used' }).map(event => {
    const data = event.data;
    return data !== null && typeof data === 'object' && !Array.isArray(data) ? data.reservation : null;
  }));
  for (const item of ledger.items(shift)) for (const slot of ledger.reservations(item.key, `${item.key}/attempt-`)) {
    if (slot.settled === null && !used.has(slot.id)) ledger.settle(slot.id, 0);
  }
}
export function crewSpend(crew: Crew): { microDollars: number; unknownCalls: number } {
  return crew.spent();
}
export function crewReservation(tools: Pick<Tools, 'config'>): number {
  return Math.min(CREW_CAP_MICROS, Math.ceil(tools.config.maxUsdBudget * 1_000_000 / (Math.max(2, tools.config.workers * tools.config.maxAttemptsPerChange) * 4)));
}
export function settledMicros(tools: Tools, shift: string): number {
  const ledger = tools.durable.ledger;
  return ledger.items(shift).flatMap(item => ledger.reservations(item.key, ''))
    .reduce((sum, reservation) => sum + (reservation.settled ?? 0), 0);
}
export function budgetReason(tools: Tools, shift: string): string {
  const budget = tools.config.maxUsdBudget;
  const ledger = tools.durable.ledger;
  const open = ledger.items(shift).flatMap(item => ledger.reservations(item.key, ''))
    .reduce((sum, reservation) => sum + (reservation.settled === null ? reservation.reserved : 0), 0);
  const left = Math.max(0, budget - (settledMicros(tools, shift) + open) / 1_000_000);
  const amount = `$${left.toFixed(2)} of $${budget.toFixed(2)}`;
  return left * 1_000_000 >= attemptReservation(tools)
    ? `${amount} was not used: it did not cover another attempt while the last ones were running.`
    : `${amount} is free. The money left for this night does not pay for another attempt.`;
}
export function reserveTirion(tools: Tools, item: string, id: string): number {
  const ledger = tools.durable.ledger;
  const budget = Math.floor(tools.config.maxUsdBudget * 1_000_000);
  const remaining = budget - settledMicros(tools, ledger.requireItem(item).shift);
  const cap = Math.max(0, Math.min(tirionReservation(tools), remaining));
  if (cap === 0) throw new BudgetExceeded();
  ledger.reserve({ id, item, source: 'tirion', capMicros: cap, budgetMicros: budget });
  return cap;
}
export function meteredTools(tools: Tools, item: string): Tools {
  const crew = tools.crew;
  const call = <T>(operation: () => Promise<T>): Promise<T> => {
    const previous = queues.get(crew) ?? Promise.resolve();
    const pending = previous.then(async () => {
      const ledger = tools.durable.ledger;
      const cap = crewReservation(tools);
      const credit = pool(tools, item);
      const reserved = credit?.crew.shift();
      const id = reserved ?? `omega-${tools.randomId()}`;
      if (!reserved) ledger.reserve({ id, item, source: 'omega', capMicros: cap, budgetMicros: Math.floor(tools.config.maxUsdBudget * 1_000_000) });
      if (reserved) claim(tools, item, id);
      const before = crew.spentMicros();
      const unknown = crewSpend(crew).unknownCalls;
      try { return await operation(); }
      catch (error) {
        if (error instanceof OmegaSpendBudgetExceededError) {
          const capUsd = error.dimension === 'usd' ? error.limit : cap / 1_000_000;
          if (crew.spentMicros() === before && crewSpend(crew).unknownCalls === unknown) throw new CrewCallBudgetRefused(capUsd);
          throw new Verdict(crewCapReason(capUsd));
        }
        throw error;
      } finally {
        ledger.settle(id, Math.max(0, crew.spentMicros() - before));
        if (crewSpend(crew).unknownCalls > unknown) ledger.appendEvent({ shift: ledger.requireItem(item).shift, item,
          kind: 'cost-unknown', level: 'WARN', message: 'The crew did not report the cost of this call.', data: { reservation: id, costKnown: false } });
      }
    });
    queues.set(crew, pending.catch(() => undefined));
    return pending;
  };
  return { ...tools, crew: { ...crew, spent: crew.spent.bind(crew), spentMicros: crew.spentMicros.bind(crew),
    rankChanges: (...args) => call(() => crew.rankChanges(...args)),
    matchAdvisory: (...args) => call(() => crew.matchAdvisory(...args)),
    planUndo: (...args) => call(() => crew.planUndo(...args)),
    inspectUndo: (...args) => call(() => crew.inspectUndo(...args)),
    writeHeadline: (...args) => call(async () => {
      const headline = await crew.writeHeadline(...args);
      if (headline.reason) {
        const shift = tools.durable.ledger.requireItem(item).shift;
        const prior = tools.durable.ledger.events().some(event => event.item === item && event.kind === 'headline-fallback');
        if (!prior) tools.durable.ledger.appendEvent({ shift, item, kind: 'headline-fallback', level: 'WARN', message: headline.reason });
      }
      return headline;
    }),
  } };
}
