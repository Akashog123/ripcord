import { BoundedOutput } from './output.js';

export class OutputLines {
  private readonly output: BoundedOutput;
  private readonly safeCuts: boolean;
  private readonly onLine: (line: string) => void;
  truncated = false;

  constructor(limit: number, safeCuts: boolean, onLine: (line: string) => void) {
    this.output = new BoundedOutput(limit);
    this.safeCuts = safeCuts;
    this.onLine = onLine;
  }

  append(chunk: Buffer): void {
    if (chunk.length === 0) return;
    this.appendLines(chunk);
  }

  private appendLines(chunk: Buffer): void {
    let start = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
      this.output.append(chunk.subarray(start, end));
      this.emit();
      this.output.reset();
      start = end + 1;
    }
    this.output.append(chunk.subarray(start));
  }

  finish(): void {
    this.truncated ||= this.output.truncated;
  }

  private emit(): void {
    const text = this.safeCuts ? this.output.redactableText() : this.output.text();
    this.truncated ||= this.output.truncated;
    this.onLine(text.replace(/\r?\n$/u, '').replace(/\r$/u, ''));
  }
}
