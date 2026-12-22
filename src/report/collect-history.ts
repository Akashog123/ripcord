import { closingEpoch } from '../pipeline/names.js';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { DurableEvent, WorkItem } from '../durable/ledger.js';
import type { Card, ReportFacts } from './types.js';
import { object } from './collect-journal.js';
import { serviceOf } from '../durable/service.js';
import { isPullChangedReason } from '../pipeline/sonar-analysis.js';

function minutes(start: string | undefined, end: string): number | null {
  const elapsed = Date.parse(end) - Date.parse(start ?? '');
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed / 60_000 : null;
}
export function restartFacts(events: DurableEvent[]): ReportFacts['restarts'] {
  return workHistory(events).restarts;
}
function rowKey(event: DurableEvent): string {
  const data = object(event.data);
  return JSON.stringify([event.item ?? null, data.epoch ?? null, data.step ?? null]);
}
export function crashFacts(events: DurableEvent[]): NonNullable<ReportFacts['crashes']> {
  const crashed = new Map<string, boolean>();
  for (const event of events) {
    const key = rowKey(event);
    if (event.kind === 'crashed') crashed.set(key, false);
    if (['finished', 'adopted'].includes(event.kind) && crashed.has(key)) crashed.set(key, true);
  }
  return { steps: crashed.size, recovered: [...crashed.values()].filter(Boolean).length };
}
export function outageFacts(events: DurableEvent[], ended: string | null = null): ReportFacts['outages'] {
  const rows = events.filter(event => ended === null || Number.isNaN(Date.parse(event.time)) || Date.parse(event.time) <= Date.parse(ended));
  const pending = new Map<string, { service: string; at: string }>();
  const outages: ReportFacts['outages'] = [];
  for (const event of rows) {
    const key = rowKey(event), service = eventService(event);
    if (event.kind === 'unavailable' && service && !pending.has(key)) pending.set(key, { service, at: event.time });
    const down = pending.get(key);
    if (!down || service !== down.service || !['finished', 'adopted'].includes(event.kind)) continue;
    pending.delete(key);
    outages.push(closedOutage(down, event.time));
  }
  for (const down of pending.values()) {
    const success = rows.filter(event => ['finished', 'adopted'].includes(event.kind)
      && eventService(event) === down.service && Date.parse(event.time) >= Date.parse(down.at))
      .toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time))[0];
    outages.push(success ? closedOutage(down, success.time) : openOutage(down));
  }
  return mergeOutages(outages);
}
function eventService(event: DurableEvent): string | null {
  const data = object(event.data);
  const reason = typeof data.reason === 'string' && data.reason ? data.reason : event.message;
  if (isPullChangedReason(reason)) return null;
  return serviceOf(typeof data.step === 'string' ? data.step : '', reason);
}
function closedOutage(down: { service: string; at: string }, end: string): ReportFacts['outages'][number] {
  const length = minutes(down.at, end);
  return length === null ? openOutage(down) : { ...openOutage(down), minutes: length, to: new Date(end).toISOString() };
}
function mergeOutages(outages: ReportFacts['outages']): ReportFacts['outages'] {
  const result: ReportFacts['outages'] = [];
  for (const outage of outages.toSorted((a, b) => Date.parse(a.from ?? '') - Date.parse(b.from ?? ''))) {
    const last = result.findLast(row => row.service === outage.service && row.from !== undefined);
    if (!last || outage.from === undefined || (last.to !== undefined && Date.parse(outage.from) > Date.parse(last.to) + 60_000)) {
      result.push({ ...outage });
      continue;
    }
    if (last.to === undefined || outage.to === undefined) { delete last.to; last.minutes = null; }
    else {
      last.to = new Date(Math.max(Date.parse(last.to), Date.parse(outage.to))).toISOString();
      last.minutes = minutes(last.from, last.to);
    }
  }
  return result;
}
function openOutage(down: { service: string; at: string }): ReportFacts['outages'][number] {
  const start = Date.parse(down.at);
  return { service: down.service, minutes: null, ...(Number.isFinite(start) ? { from: new Date(start).toISOString() } : {}) };
}
function mergedSpans(spans: { start: number; end: number }[]): { start: number; end: number }[] {
  const merged: { start: number; end: number }[] = [];
  for (const span of spans.toSorted((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}
function unionMinutes(spans: { start: number; end: number }[]): number {
  return mergedSpans(spans).reduce((total, span) => total + span.end - span.start, 0) / 60_000;
}
function addWorkSpan(spans: { start: number; end: number }[], start: string, end: string): void {
  if (minutes(start, end) !== null) spans.push({ start: Date.parse(start), end: Date.parse(end) });
}
function recordRestart(event: DurableEvent, previous: DurableEvent | undefined, pending: Map<string, DurableEvent>, kept: number): ReportFacts['restarts'][number] {
  return { at: event.time, downMinutes: minutes(previous?.time, event.time), kept,
    ...(previous?.kind === 'stopped-by-hand' ? { stoppedByHand: true } : {}),
    interrupted: [...pending.values()].map(start => ({ item: start.item ?? null,
      step: typeof object(start.data).step === 'string' ? String(object(start.data).step) : null })) };
}
function workHistory(events: DurableEvent[]) {
  const pending = new Map<string, DurableEvent>();
  const finished = new Set<string>();
  const spans: { start: number; end: number }[] = [];
  const restarts: ReportFacts['restarts'] = [];
  for (const [index, event] of events.entries()) {
    if (event.kind === 'resumed') {
      const previous = events[index - 1];
      restarts.push(recordRestart(event, previous, pending, finished.size));
      if (previous) for (const start of pending.values()) addWorkSpan(spans, start.time, previous.time);
      pending.clear();
    }
    trackStep(event, pending, finished, spans);
  }
  return { pending, spans, restarts };
}
function trackStep(event: DurableEvent, pending: Map<string, DurableEvent>, finished: Set<string>, spans: { start: number; end: number }[]): void {
  const key = rowKey(event);
  if (event.kind === 'started') pending.set(key, event);
  if (!['finished', 'verdict', 'unavailable', 'crashed', 'poisoned', 'adopted', 'crew-call-refused'].includes(event.kind)) return;
  const start = pending.get(key);
  if (start) addWorkSpan(spans, start.time, event.time);
  pending.delete(key);
  if (['finished', 'adopted'].includes(event.kind)) finished.add(key);
}
export function workingMinutes(events: DurableEvent[]): number | null {
  const { pending, spans } = workHistory(events);
  if (pending.size || !spans.length) return null;
  const measured = unionMinutes(spans);
  // Equal timestamps cannot resolve how long the recorded work took.
  return measured > 0 ? measured : null;
}
export function changeSpans(items: WorkItem[], events: DurableEvent[]): NonNullable<ReportFacts['spans']> {
  return items.flatMap(item => {
    if (item.closed === null) return [];
    const first = events.find(event => event.item === item.key && event.kind === 'started'
      && (/^(?:write|prove)-\d+$/u.test(String(object(event.data).epoch))
        || object(event.data).epoch === closingEpoch(item.outcome ?? 'not_checked')));
    if (!first || minutes(first.time, item.closed) === null) return [];
    return [{ name: item.name, from: first.time, to: item.closed }];
  });
}
export function lessonFacts(file: string | undefined, shift: string, cards: Card[], repo: string): ReportFacts['lessons'] {
  if (!file || !existsSync(file)) return [];
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    if (!database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='omega_memory'").get()) return [];
    const rows = database.prepare("SELECT id, content, metadata_json FROM omega_memory WHERE scope='workspace' AND workspace_id=? ORDER BY created_at, id").all(repo);
    return rows.flatMap(row => {
      const metadata: unknown = typeof row.metadata_json === 'string' ? JSON.parse(row.metadata_json) : null;
      const key = object(metadata).key;
      if (typeof key !== 'string' || !key.startsWith(shift + '/')) return [];
      return [{ text: String(row.content), from: key.slice(shift.length + 1), usedBy: cards.filter(card => card.lessonsUsed.includes(String(row.id))).map(card => card.name) }];
    });
  } finally { database.close(); }
}
