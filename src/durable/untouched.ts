import type { DurableEvent } from './ledger.js';

export const untouchedReason = 'Not checked: the night ended before its turn.';
export const unfinishedReason = 'Not checked: the night ended before all checks finished.';

export function untouchedOutcome(event: DurableEvent): boolean {
  return event.kind === 'outcome' && event.message.includes(untouchedReason);
}
export function untouchedSummary(event: DurableEvent, count: number): DurableEvent {
  return { sequence: event.sequence, time: event.time, shift: event.shift, level: event.level,
    kind: 'untouched-summary', data: { word: 'SKIPPED', count },
    message: `${event.message.startsWith('DRILL ') ? 'DRILL ' : ''}${String(count)} ${count === 1 ? 'change' : 'changes'}: the night ended before their turn. The report lists them.` };
}
export function groupedOutcomes(events: DurableEvent[]): DurableEvent[] {
  const summaries = new Set(events.filter(event => event.kind === 'untouched-summary').map(event => event.shift));
  const untouched = events.filter(event => untouchedOutcome(event) && !summaries.has(event.shift));
  const last = untouched.at(-1);
  return events.flatMap(event => {
    if (!untouchedOutcome(event)) return [event];
    return event === last ? [untouchedSummary(event, untouched.length)] : [];
  });
}
