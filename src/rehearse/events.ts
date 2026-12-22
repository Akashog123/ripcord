import { z } from 'zod';

const eventSchema = z.object({
  type: z.enum(['test:dequeue', 'test:pass', 'test:fail', 'test:summary']),
  name: z.string().optional(), nesting: z.number().int().nonnegative().optional(),
  file: z.string().optional(), line: z.number().optional(),
  skip: z.union([z.boolean(), z.string()]).optional(), todo: z.union([z.boolean(), z.string()]).optional(),
  kind: z.enum(['suite', 'test']).optional(), error: z.string().optional(), message: z.string().optional(),
  errorName: z.string().optional(), errorCode: z.union([z.string(), z.number()]).optional(),
  counts: z.object({ tests: z.number(), passed: z.number(), failed: z.number(), skipped: z.number(),
    todo: z.number(), cancelled: z.number().optional(), suites: z.number().optional() }).optional(),
});
type Event = z.infer<typeof eventSchema>;
export type TestStatus = 'pass' | 'fail' | 'skip' | 'todo' | 'unfinished';
export interface TestRecord {
  name: string; path: string; parents: string[]; line: number | null; occurrence: number;
  status: TestStatus; failureType: string | null; message: string | null;
  errorName?: string; errorCode?: string | number;
}
export interface ParsedEvents { tests: TestRecord[]; running: TestRecord | null; complete: boolean; timedOut: boolean }
interface Active { event: Event; record: TestRecord; finished: boolean; kind: string | undefined }

function status(event: Event): TestStatus {
  if (event.skip !== undefined && event.skip !== false) return 'skip';
  if (event.todo !== undefined && event.todo !== false) return 'todo';
  return event.type === 'test:fail' ? 'fail' : 'pass';
}

function start(event: Event, stack: Active[], occurrences: Map<string, number>): Active {
  const parents = stack.slice(0, event.nesting ?? 0).map(entry => entry.record.name);
  const name = event.name ?? '';
  const path = [...parents, name].join(' > ');
  const key = JSON.stringify([...parents, name]);
  const occurrence = (occurrences.get(key) ?? 0) + 1;
  occurrences.set(key, occurrence);
  return { event, finished: false, kind: event.kind, record: { name, path, parents, line: event.line ?? null,
    occurrence, status: 'unfinished', failureType: 'unfinished', message: null } };
}

function finish(event: Event, entries: Active[], stack: Active[], occurrences: Map<string, number>): void {
  const entry = entries.findLast(item => !item.finished && item.event.name === event.name
    && item.event.nesting === event.nesting && item.event.line === event.line) ?? start(event, stack, occurrences);
  if (!entries.includes(entry)) entries.push(entry);
  entry.finished = true;
  entry.kind = event.kind;
  Object.assign(entry.record, { status: status(event), failureType: event.error ?? null, message: event.message ?? null,
    ...(event.errorName === undefined ? {} : { errorName: event.errorName }),
    ...(event.errorCode === undefined ? {} : { errorCode: event.errorCode }) });
}

function countsMatch(entries: Active[], summary: Event | undefined): boolean {
  const counts = summary?.counts;
  if (!counts || entries.some(entry => !entry.finished)) return false;
  const tests = entries.filter(entry => entry.kind !== 'suite');
  return tests.length === counts.tests && tests.filter(entry => entry.record.status === 'pass').length === counts.passed
    && tests.filter(entry => entry.record.status === 'fail').length === counts.failed
    && tests.filter(entry => entry.record.status === 'skip').length === counts.skipped
    && tests.filter(entry => entry.record.status === 'todo').length === counts.todo
    && (counts.cancelled ?? 0) === 0;
}

export function failureSignature(test: TestRecord): string {
  return JSON.stringify([test.failureType, test.errorName ?? null, test.errorCode ?? null]);
}

export function testKey(test: TestRecord): string {
  return JSON.stringify([...test.parents, test.name, test.occurrence]);
}

export function parseEvents(text: string): ParsedEvents {
  const entries: Active[] = [];
  const stack: Active[] = [];
  const occurrences = new Map<string, number>();
  let summary: Event | undefined;
  let malformed = false;
  for (const line of text.split('\n').filter(Boolean)) {
    let parsed: unknown;
    try { parsed = JSON.parse(line) as unknown; }
    catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      malformed = true;
      continue;
    }
    const checked = eventSchema.safeParse(parsed);
    if (!checked.success) { malformed = true; continue; }
    const event = checked.data;
    if (event.type === 'test:summary') { summary = event; continue; }
    if (event.type !== 'test:dequeue') { finish(event, entries, stack, occurrences); continue; }
    const entry = start(event, stack, occurrences);
    stack.length = event.nesting ?? 0;
    stack.push(entry);
    entries.push(entry);
  }
  const running = entries.findLast(entry => !entry.finished);
  const tests = entries.filter(entry => entry.kind !== 'suite'
    || (entry.record.status === 'fail' && entry.record.failureType !== 'subtestsFailed')).map(entry => entry.record);
  tests.sort((a, b) => testKey(a).localeCompare(testKey(b)));
  const timeout = tests.findLast(test => test.failureType === 'testTimeoutFailure');
  return { tests, running: running?.record ?? timeout ?? null, complete: !malformed && countsMatch(entries, summary), timedOut: timeout !== undefined };
}
