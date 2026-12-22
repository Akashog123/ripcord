import { closingEpoch } from '../pipeline/names.js';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { DurableEvent, WorkItem } from '../durable/ledger.js';
import type { Card, ReportFacts } from './types.js';
import { object } from './collect-journal.js';
import { serviceOf } from '../durable/service.js';

function minutes(start: string | undefined, end: string): number | null {
  const elapsed = Date.parse(end) - Date.parse(start ?? '');
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed / 60_000 : null;
}
export function restartFacts(events: DurableEvent[]): ReportFacts['restarts'] {
  return events.flatMap((event, index) => {
    if (event.kind !== 'resumed') return [];
    const data = object(event.data);
    const items = Array.isArray(data.items) ? data.items : [];
    const active = items.length === 1 ? object(items[0]) : {};
    return [{ at: event.time, downMinutes: minutes(events[index - 1]?.time, event.time),
      ...(events[index - 1]?.kind === 'stopped-by-hand' ? { stoppedByHand: true } : {}),
      item: typeof active.item === 'string' ? active.item : event.item ?? null,
      step: typeof active.step === 'string' ? active.step : null }];
  });
}
function rowKey(event: DurableEvent): string {
  const data = object(event.data);
  return JSON.stringify([event.item ?? null, data.epoch ?? null, data.step ?? null]);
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
function interruptWork(pending: Map<string, string>, spans: { start: number; end: number }[], end: string | undefined): void {
  if (end) for (const start of pending.values()) addWorkSpan(spans, start, end);
  pending.clear();
}
export function workingMinutes(events: DurableEvent[]): number | null {
  const pending = new Map<string, string>();
  const spans: { start: number; end: number }[] = [];
  for (const [index, event] of events.entries()) {
    if (event.kind === 'resumed') interruptWork(pending, spans, events[index - 1]?.time);
    const key = rowKey(event);
    if (event.kind === 'started') pending.set(key, event.time);
    if (!['finished', 'verdict', 'unavailable', 'crashed', 'poisoned', 'adopted'].includes(event.kind)) continue;
    const start = pending.get(key);
    if (start) addWorkSpan(spans, start, event.time);
    pending.delete(key);
  }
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
