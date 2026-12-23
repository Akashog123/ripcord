import { Unavailable } from '../durable/errors.js';
import { createRedactor } from '../redact.js';

export class BadAdvisoryAnswer extends Error {}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
}

function chain(error: unknown): Record<string, unknown>[] {
  const result: Record<string, unknown>[] = [];
  let current = record(error);
  while (current && result.length < 7 && !result.includes(current)) {
    result.push(current);
    current = record(current.cause);
  }
  return result;
}

function statusOf(error: Record<string, unknown>): number | undefined {
  const value = error.status ?? error.statusCode ?? record(error.response)?.status;
  if (typeof value === 'number') return value;
  const match = typeof error.message === 'string' ? /\bHTTP\s+(\d{3})\b/iu.exec(error.message) : null;
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

export function httpStatus(error: unknown): number | undefined {
  return chain(error).map(statusOf).find(status => status !== undefined);
}

export function requestWasRejected(error: unknown): boolean {
  const status = httpStatus(error);
  if (status !== undefined) return ![502, 504, 524].includes(status);
  return chain(error).some(part => {
    const code = typeof part.code === 'string' ? part.code : '';
    const message = typeof part.message === 'string' ? part.message : '';
    return /^(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN)$/iu.test(code)
      || /\b(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN)\b|\bconnection refused\b/iu.test(message);
  });
}

export function isModelDown(error: unknown): boolean {
  const status = chain(error).map(statusOf).find(value => value !== undefined && value >= 400);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500 && status < 600;
  if (error instanceof Unavailable) return true;
  return chain(error).some(part => {
    const message = typeof part.message === 'string' ? part.message : '';
    const code = typeof part.code === 'string' ? part.code : '';
    return /ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR|DEADLINE|TIMEOUT/iu.test(code)
      || /network|fetch failed|timed?\s*out|timeout|socket|connection|overloaded|rate[ _-]?limit|temporarily unavailable|try again later|provider stream failed/iu.test(`${code} ${message}`);
  });
}

function retryHeader(headers: unknown): string | undefined {
  if (headers instanceof Headers) return headers.get('retry-after') ?? undefined;
  const entry = Object.entries(record(headers) ?? {}).find(([name]) => name.toLowerCase() === 'retry-after');
  const value = entry?.[1];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function headerDelay(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (/^\s*\d+(?:\.\d+)?\s*$/u.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function textDelay(message: unknown): number | undefined {
  if (typeof message !== 'string') return undefined;
  const label = /retry[ -]after\b/iu.exec(message);
  if (!label) return undefined;
  const suffix = message.slice(label.index + label[0].length).trim().replace(/^[:=]\s*/u, '');
  const match = /^(\d{1,12}(?:\.\d{1,6})?)\s{0,16}([a-z]{0,16})/iu.exec(suffix);
  if (!match?.[1]) return undefined;
  const unit = match[2]?.toLowerCase() ?? '';
  let multiplier = 1000;
  if (unit === 'ms' || unit.startsWith('millisecond')) multiplier = 1;
  else if (unit.startsWith('m')) multiplier = 60_000;
  return Number(match[1]) * multiplier;
}

export function retryAfterMs(error: unknown): number | undefined {
  for (const part of chain(error)) {
    if (typeof part.retryAfterMs === 'number' && Number.isFinite(part.retryAfterMs) && part.retryAfterMs >= 0) return part.retryAfterMs;
    const header = retryHeader(part.headers) ?? retryHeader(record(part.response)?.headers);
    const delay = headerDelay(header) ?? textDelay(part.message);
    if (delay !== undefined && Number.isFinite(delay)) return delay;
  }
  return undefined;
}

export function errorSummary(error: unknown, apiKey?: string): string {
  const parts = chain(error);
  const status = parts.map(statusOf).find(value => value !== undefined);
  const message = parts.map(part => part.message).findLast(value => typeof value === 'string' && value.trim().length > 0);
  const redact = createRedactor(apiKey === undefined ? [] : [apiKey]);
  let cleaned = typeof message === 'string' ? message : 'Unknown error';
  // Configured keys can be shorter than the generic redactor's six-character minimum.
  if (apiKey) cleaned = cleaned.replaceAll(apiKey, '[redacted]');
  cleaned = redact(cleaned).replaceAll(/[\r\n\t]/gu, ' ').slice(0, 200);
  const prefix = status === undefined ? '' : 'HTTP ' + String(status) + ' ';
  return prefix + cleaned;
}

export function modelUnavailable(error: unknown, message: string, apiKey?: string): Unavailable {
  return new Unavailable(`${message}: ${errorSummary(error, apiKey).slice(0, 200)}`, retryAfterMs(error));
}
