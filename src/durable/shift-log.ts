import { closeSync, fsyncSync, mkdirSync, openSync, readSync, statSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRedactor, type Redactor } from '../redact.js';
import type { OmegaDurableTaskJournalRecord, OmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import type { DurableEvent, Ledger } from './ledger.js';
import { positiveInteger } from './json.js';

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
  const count = `${String(finished.size)} finished steps will not run again`;
  if (next < 0) return `continues after ${epoch}, ${count}`;
  const step = ids[next] ?? '-';
  if (limits.startsOf(step) >= limits.maxStarts) return `no starts left for ${step}`;
  return `continues at step ${String(next + 1)} of ${String(ids.length)} (${ids[next] ?? '-'}) of ${epoch}, ${count}`;
}

export class ShiftLog {
  readonly file: string;
  private readonly redact: Redactor;
  constructor(file: string = join('runs', 'night-shift.log'), redact: Redactor = createRedactor([])) {
    this.file = file;
    this.redact = redact;
  }

  append(event: DurableEvent, itemName = event.item ?? '-'): void {
    const line = `${event.time}  ${event.level}  ${itemName}  ${event.message}`;
    this.appendLine(line);
  }
  appendLine(text: string): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const file = openSync(this.file, 'a+');
    try {
      const size = statSync(this.file).size;
      if (size > 0) {
        const last = Buffer.alloc(1);
        readSync(file, last, 0, 1, size - 1);
        if (last[0] !== 10) writeSync(file, '\n');
      }
      writeSync(file, `${escapeControls(this.redact(text))}\n`);
      fsyncSync(file);
    } finally { closeSync(file); }
  }

  async resume(options: {
    shift: string; ledger: Ledger; journal: OmegaDurableTaskJournalStore;
    epochs: Readonly<Record<string, readonly string[]>>; maxAttempts: number; maxStarts?: number;
  }): Promise<void> {
    positiveInteger(options.maxAttempts, 'maxAttempts', 0);
    options.ledger.assertOutsideTransaction();
    for (const item of options.ledger.openItems(options.shift)) {
      const records = await options.journal.list({ taskId: item.key });
      const active = records.toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt) || epochOrder(a.epochId) - epochOrder(b.epochId)).at(-1);
      if (!active) continue;
      const epoch = records.filter(record => record.epochId === active.epochId);
      const position = resumePosition(active.epochId, epoch, options.epochs[active.epochId], {
        maxAttempts: options.maxAttempts, maxStarts: options.maxStarts ?? 5,
        startsOf: step => options.ledger.startsOf(item.key, active.epochId, step),
      });
      this.appendLine(`RESUMING INTERRUPTED SHIFT ${options.shift}: ${item.name} ${position}`);
    }
  }
}
