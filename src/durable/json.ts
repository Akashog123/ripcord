import type { Redactor } from '../redact.js';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Results = Readonly<Record<string, Json>>;

export function assertJson(value: unknown, ancestors = new Set<object>()): asserts value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object' || ancestors.has(value)) throw new TypeError('Expected plain JSON');
  const prototype: unknown = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('Expected plain JSON');
  }
  ancestors.add(value);
  if (Object.getOwnPropertySymbols(value).length > 0) throw new TypeError('Expected plain JSON');
  for (const entry of Object.values(value)) assertJson(entry, ancestors);
  if (Array.isArray(value) && Object.keys(value).length !== value.length) throw new TypeError('Sparse JSON array');
  ancestors.delete(value);
}

export const redactJson = (value: unknown, redact: Redactor): Json => {
  assertJson(value);
  let result: Json = value;
  if (typeof value === 'string') result = redact(value);
  else if (Array.isArray(value)) result = value.map(entry => redactJson(entry, redact));
  else if (value !== null && typeof value === 'object') {
    result = Object.fromEntries(Object.entries(value).map(([key, entry]) => [redact(key), redactJson(entry, redact)]));
  }
  return result;
}

export function parseJson(text: string): Json {
  const value: unknown = JSON.parse(text);
  assertJson(value);
  return value;
}

export function positiveInteger(value: number, name: string, minimum = 1): void {
  if (!Number.isSafeInteger(value) || value < minimum) throw new RangeError(`Invalid ${name}`);
}

export function iso(value: Date | string): string {
  return new Date(value).toISOString();
}
