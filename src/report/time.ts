import { localTimestamp } from '../durable/time.js';

// The recorded offset, not the reader's or renderer's zone, owns report times.
class RecordedDate extends Date {
  private readonly offset: number;
  constructor(value: string, offset: number) {
    super(Date.parse(value) + offset * 60_000);
    this.offset = offset;
  }
  override getFullYear(): number { return this.getUTCFullYear(); }
  override getMonth(): number { return this.getUTCMonth(); }
  override getDate(): number { return this.getUTCDate(); }
  override getHours(): number { return this.getUTCHours(); }
  override getMinutes(): number { return this.getUTCMinutes(); }
  override getSeconds(): number { return this.getUTCSeconds(); }
  override getTimezoneOffset(): number { return -this.offset; }
}
export function reportTimestamp(value: string | null, offset = 0): string | null {
  if (value === null || !Number.isFinite(Date.parse(value))) return null;
  return localTimestamp(new RecordedDate(value, offset));
}
export function reportTime(value: string | null, offset = 0): string {
  return reportTimestamp(value, offset)?.slice(0, 16).replace('T', ' ') ?? 'unknown';
}
export function clock(value: string, offset = 0): string {
  return reportTimestamp(value, offset)?.slice(11, 16) ?? 'unknown';
}
export function timeZone(offset = 0): string {
  if (offset === 0) return 'Times are UTC';
  const sign = offset < 0 ? '-' : '+';
  return 'Times are UTC' + sign + String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0') + ':' + String(Math.abs(offset) % 60).padStart(2, '0');
}
