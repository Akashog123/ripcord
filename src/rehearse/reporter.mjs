import { appendFileSync } from 'node:fs';

/**
 * @typedef {{ type: string, data: { name?: string, nesting?: number, file?: string, line?: number,
 * skip?: boolean | string, todo?: boolean | string, counts?: object,
 * details?: { type?: string, error?: { failureType?: string, name?: string, code?: string | number, message?: string | number | boolean, cause?: { name?: string, code?: string | number, message?: string | number | boolean } } } } }} Event
 * @param {AsyncIterable<Event>} source
 */
export default async function* report(source) {
  const out = process.env.RIPCORD_EVENTS;
  if (!out) throw new Error('RIPCORD_EVENTS is required');
  for await (const { type, data } of source) {
    if (!['test:dequeue', 'test:pass', 'test:fail', 'test:summary'].includes(type)) continue;
    appendFileSync(out, JSON.stringify({
      type, name: data.name, nesting: data.nesting, file: data.file, line: data.line,
      skip: data.skip, todo: data.todo, kind: data.details?.type, counts: data.counts,
      error: data.details?.error?.failureType,
      errorName: data.details?.error?.cause?.name ?? data.details?.error?.name,
      errorCode: data.details?.error?.cause?.code ?? data.details?.error?.code,
      message: String(data.details?.error?.cause?.message ?? data.details?.error?.message ?? '').slice(0, 2000) || undefined,
    }) + '\n');
    yield '';
  }
}
