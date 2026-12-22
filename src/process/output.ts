const CUT = Buffer.from('\n[... output truncated ...]\n');

export class BoundedOutput {
  private readonly buffer: Buffer;
  private length = 0;
  private tailOffset = 0;
  private readonly headSize: number;
  private readonly tailSize: number;
  truncated = false;
  private capped = false;

  reset(): void {
    this.length = 0;
    this.tailOffset = 0;
    this.truncated = false;
    this.capped = false;
  }

  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
    this.buffer = Buffer.alloc(limit);
    const available = Math.max(0, limit - CUT.length);
    this.headSize = Math.ceil(available / 2);
    this.tailSize = Math.floor(available / 2);
  }

  append(chunk: Buffer): void {
    if (!this.capped && this.length + chunk.length <= this.limit) {
      chunk.copy(this.buffer, this.length);
      this.length += chunk.length;
      return;
    }
    if (!this.capped) this.startTruncation();
    this.appendTail(chunk);
  }

  private startTruncation(): void {
    const previous = Buffer.from(this.buffer.subarray(0, this.length));
    this.truncated = true;
    this.capped = true;
    this.length = Math.min(this.length, this.headSize);
    this.appendTail(previous.subarray(this.headSize));
  }

  private appendTail(chunk: Buffer): void {
    const missingHead = this.headSize - this.length;
    if (missingHead > 0) {
      const copied = chunk.copy(this.buffer, this.length, 0, missingHead);
      this.length += copied;
      chunk = chunk.subarray(copied);
    }
    if (this.tailSize === 0 || chunk.length === 0) return;
    if (chunk.length >= this.tailSize) {
      chunk.subarray(-this.tailSize).copy(this.buffer, this.headSize);
      this.tailOffset = 0;
      return;
    }
    const first = Math.min(chunk.length, this.tailSize - this.tailOffset);
    chunk.copy(this.buffer, this.headSize + this.tailOffset, 0, first);
    chunk.copy(this.buffer, this.headSize, first);
    this.tailOffset = (this.tailOffset + chunk.length) % this.tailSize;
  }

  text(): string {
    if (!this.capped) {
      const text = this.buffer.subarray(0, this.length).toString('utf8');
      if (Buffer.byteLength(text) <= this.limit) return text;
      this.startTruncation();
    }
    if (this.limit < CUT.length) return CUT.subarray(0, this.limit).toString();
    const end = this.headSize + this.tailSize;
    const tail = Buffer.concat([
      this.buffer.subarray(this.headSize + this.tailOffset, end),
      this.buffer.subarray(this.headSize, this.headSize + this.tailOffset),
    ]);
    return this.decode(this.buffer.subarray(0, this.headSize), this.headSize)
      + CUT.toString()
      + this.decode(tail, this.tailSize, true);
  }

  redactableText(): string {
    const text = this.text();
    if (!this.capped || this.limit < CUT.length) return text;
    const cut = this.decode(this.buffer.subarray(0, this.headSize), this.headSize).length;
    let left = cut;
    let right = cut + CUT.length;
    while (left > 0 && !/\s/u.test(text[left - 1] ?? '')) left--;
    // A partial first line can have lost the scheme that identified its credentials.
    const newline = text.indexOf('\n', right);
    right = newline < 0 ? text.length : newline + 1;
    return text.slice(0, left) + CUT.toString() + text.slice(right);
  }

  private decode(buffer: Buffer, limit = this.limit, keepEnd = false): string {
    const text = buffer.toString('utf8');
    if (Buffer.byteLength(text) <= limit) return text;
    this.truncated = true;
    // Invalid UTF-8 expands to replacement characters, so enforce each byte budget again.
    const source: string[] = [];
    for (const character of text) source.push(character);
    if (keepEnd) source.reverse();
    const characters: string[] = [];
    let bytes = 0;
    for (const character of source) {
      bytes += Buffer.byteLength(character);
      if (bytes > limit) break;
      characters.push(character);
    }
    if (keepEnd) characters.reverse();
    return characters.join('');
  }
}
