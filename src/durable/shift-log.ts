import { countText } from './count.js';
import { closeSync, fsyncSync, mkdirSync, openSync, readSync, statSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRedactor, type Redactor } from '../redact.js';
import type { OmegaDurableTaskJournalRecord, OmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import type { DurableEvent, Ledger, WorkItem } from './ledger.js';
import { positiveInteger } from './json.js';
import { localTimestamp } from './time.js';
import { logWord } from './log-word.js';

export function escapeControls(text: string): string {
  return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, character => {
    const code = character.codePointAt(0);
    return `\\u${(code ?? 0).toString(16).padStart(4, '0')}`;
  });
}

function epochOrder(epoch: string): number {
  const match = /^(write|prove)-(\d+)$/u.exec(epoch);
  return match ? Number(match[2]) * 2 + Number(match[1] === 'prove') : 0;
}

interface ResumeLimits { maxAttempts: number; maxStarts: number; startsOf(step: string): number }
function resumePosition(epoch: string, records: readonly OmegaDurableTaskJournalRecord[], ids: readonly string[] | undefined, limits: ResumeLimits): string {
  if (records.some(record => record.status === 'failed')) {
    if (Math.floor(epochOrder(epoch) / 2) >= limits.maxAttempts) return `no attempts left after ${epoch}`;
    return `continues with the next attempt after ${epoch}`;
  }
  if (!ids) return `continues in ${epoch}, step list unavailable`;
  const finished = new Set(records.filter(record => record.status === 'succeeded').map(record => record.stepId));
  const next = ids.findIndex(id => !finished.has(id));
  const count = countText(finished.size, 'finished step will not run again', 'finished steps will not run again');
  if (next < 0) return `continues after ${epoch}, ${count}`;
  const step = ids[next] ?? '-';
  if (limits.startsOf(step) >= limits.maxStarts) return `no starts left for ${step}`;
  return `continues at step ${String(next + 1)} of ${String(ids.length)} (${ids[next] ?? '-'}) of ${epoch}, ${count}`;
}

export interface ResumeSequence { epochs: Readonly<Record<string, readonly string[]>>; unit: string }
interface ResumeOptions {
  shift: string; ledger: Ledger; journal: OmegaDurableTaskJournalStore;
  epochs: Readonly<Record<string, readonly string[]>>; maxAttempts: number; maxStarts?: number;
  sequences?: Readonly<Record<string, ResumeSequence>>;
}
function sequencePosition(records: readonly OmegaDurableTaskJournalRecord[], sequence: ResumeSequence,
  options: ResumeOptions, item: WorkItem): string | undefined {
  const steps = Object.entries(sequence.epochs).flatMap(([epoch, ids]) => ids.map(id => ({ epoch, id })));
  if (steps.length === 0) return undefined;
  const finished = new Set(records.filter(row => row.status === 'succeeded' || row.status === 'failed')
    .map(row => `${row.epochId}\0${row.stepId}`));
  const complete = (step: { epoch: string; id: string }): boolean => finished.has(`${step.epoch}\0${step.id}`)
    || options.ledger.startsOf(item.key, step.epoch, step.id) >= (options.maxStarts ?? 5);
  const completed = steps.filter(complete).length;
  const next = steps.find(step => !complete(step));
  return `continues with ${next?.id ?? 'saved results'}, ${String(completed)} of ${String(steps.length)} ${sequence.unit}`;
}
function itemPosition(options: ResumeOptions, item: WorkItem, records: readonly OmegaDurableTaskJournalRecord[]): string | undefined {
  const sequence = options.sequences?.[item.key];
  if (sequence) return sequencePosition(records, sequence, options, item);
  const active = records.toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt) || epochOrder(a.epochId) - epochOrder(b.epochId)).at(-1);
  if (!active || (item.name.startsWith('c-') && records.every(record => record.epochId === 'probe' && record.status === 'succeeded'))) return undefined;
  return resumePosition(active.epochId, records.filter(record => record.epochId === active.epochId), options.epochs[active.epochId], {
    maxAttempts: options.maxAttempts, maxStarts: options.maxStarts ?? 5,
    startsOf: step => options.ledger.startsOf(item.key, active.epochId, step),
  });
}

export interface ShiftLogOptions {
  screen?: (line: string) => void;
  present?: (line: string) => string;
  write?: (file: string, text: string) => void;
  retryMs?: number;
}
function writeLog(fileName: string, text: string): void {
  mkdirSync(dirname(fileName), { recursive: true });
  const file = openSync(fileName, 'a+');
  try {
    const size = statSync(fileName).size;
    if (size > 0) {
      const last = Buffer.alloc(1);
      readSync(file, last, 0, 1, size - 1);
      if (last[0] !== 10) writeSync(file, '\n');
    }
    writeSync(file, text);
    fsyncSync(file);
  } finally { closeSync(file); }
}
export class ShiftLog {
  readonly file: string;
  private readonly redact: Redactor;
  private readonly options: ShiftLogOptions;
  private pending: string[] = [];
  private retry: ReturnType<typeof setTimeout> | undefined;
  constructor(file: string = join('runs', 'night-shift.log'), redact: Redactor = createRedactor([]), options: ShiftLogOptions = {}) {
    this.file = file;
    this.redact = redact;
    this.options = options;
  }

  append(event: DurableEvent, word = event.kind.toUpperCase()): void {
    const visible = logWord(event, word);
    if (visible === undefined) return;
    const line = `${localTimestamp(new Date(event.time))} ${visible.padEnd(8)} ${event.message}`;
    this.appendLine(line);
  }
  appendLine(text: string): void {
    const line = escapeControls(this.redact(text));
    this.options.screen?.(escapeControls(this.redact(this.options.present?.(line) ?? line)));
    this.pending.push(line + '\n');
    if (!this.retry) this.drain(0);
  }
  private drain(attempt: number): void {
    this.retry = undefined;
    try {
      (this.options.write ?? writeLog)(this.file, this.pending.join(''));
      this.pending = [];
    } catch {
      // The ledger is authoritative. Retain these lines even when all short retries fail.
      if (attempt < 2) this.retry = setTimeout(() => { this.drain(attempt + 1); }, this.options.retryMs ?? 25);
    }
  }

  async resume(options: ResumeOptions): Promise<void> {
    positiveInteger(options.maxAttempts, 'maxAttempts', 0);
    options.ledger.assertOutsideTransaction();
    const line = (message: string): void => { this.append({ sequence: 0, time: options.ledger.now(), shift: options.shift,
      kind: 'resume', level: 'INFO', message: `${options.ledger.requireShift(options.shift).mode === 'drill' ? 'DRILL ' : ''}${message}`, data: null }); };
    line(`RESUMING INTERRUPTED SHIFT ${options.shift}`);
    for (const item of options.ledger.openItems(options.shift)) {
      const records = await options.journal.list({ taskId: item.key });
      const position = itemPosition(options, item, records);
      if (position === undefined) continue;
      const payload = item.payload;
      const change = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload.change : null;
      const fields = change !== null && typeof change === 'object' && !Array.isArray(change) ? change : {};
      let reference = item.name;
      if (typeof fields.pr === 'number') reference = '#' + String(fields.pr);
      else if (typeof fields.commit === 'string') reference = fields.commit.slice(0, 10);
      line(`${reference} ${position}`);
    }
  }
}
