import { join } from 'node:path';
import { ShiftLog, escapeControls, type DurableEvent } from '../durable/index.js';
import { localTimestamp } from '../durable/time.js';

export class DrillLog extends ShiftLog {
  private readonly output: (text: string) => void;
  constructor(root: string, output: (text: string) => void) { super(join(root, 'night-shift.log')); this.output = output; }
  override append(event: DurableEvent, word = event.kind.toUpperCase()): void {
    const time = localTimestamp(new Date(event.time)).replace('T', ' ').replace(/([+-]\d{2}:\d{2})$/u, ' $1');
    this.appendLine(`${time} DRILL ${word.padEnd(8)} ${event.message.replace(/^DRILL /u, '')}`);
  }
  override appendLine(text: string): void {
    const line = escapeControls(text);
    super.appendLine(line);
    this.output(line);
  }
}
