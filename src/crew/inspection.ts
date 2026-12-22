import type { RunOutput } from '@future-agi/omega-core';
import type { createOmega } from '@future-agi/omega-sdk';
import { runOptions } from './run.js';
import { inspectionSchema } from './schemas.js';
import { repositoryInput } from './prompts.js';

function completeText(run: RunOutput): string | undefined {
  if (run.outputTruncation || run.truncated || run.truncation || run.stopReason) return undefined;
  if (typeof run.content === 'string') return run.content;
  if (run.content.some(part => part.type !== 'text')) return undefined;
  return run.content.map(part => part.type === 'text' ? part.text : '').join('');
}

function repeatedVerdict(text: string): boolean {
  let found = false;
  // Consume every string token so quoted keys inside a value cannot be counted as object keys.
  for (const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"/gu)) {
    if (!/^\s*:/u.test(text.slice(token.index + token[0].length))) continue;
    const key: unknown = JSON.parse(token[0]);
    if (key !== 'verdict') continue;
    if (found) return true;
    found = true;
  }
  return false;
}

function parseInspection(run: RunOutput) {
  const content = completeText(run)?.trim();
  if (!content) return undefined;
  // Only a single fence around the entire answer is allowed, never extracted JSON fragments.
  const fence = /^```(?:json)?[\t ]*\r?\n([\s\S]*?)\r?\n```$/iu.exec(content);
  let value: unknown;
  try {
    const json = fence?.[1] ?? content;
    if (repeatedVerdict(json)) return undefined;
    value = JSON.parse(json);
  } catch { return undefined; }
  const result = inspectionSchema.safeParse(value);
  if (!result.success) return undefined;
  const parsed = result.data;
  if (parsed.verdict === 'objection' && parsed.file.startsWith('./')) parsed.file = parsed.file.slice(2);
  return parsed;
}

function proseWithoutApproval(text: string): boolean {
  try { JSON.parse(text); return false; }
  catch { return !/^\s*(?:no_objection|approved|I approve)[.!]?\s*$/iu.test(text); }
}

function unusableReply(run: RunOutput, truncated: boolean) {
  const full = typeof run.content === 'string' ? run.content
    : run.content.map(part => part.type === 'text' ? part.text : '[non-text content]').join('');
  const text = full.length > 8192 ? `${full.slice(0, 8160)}\n[reply truncated]` : full;
  const cut = truncated || completeText(run) === undefined || full.length > 8192;
  const claim = cut || /objection/iu.test(full.replaceAll(/no_objection/giu, '')) || proseWithoutApproval(full);
  return { text, withdrawn: claim ? `Unusable first reply: ${text}` : undefined };
}

export async function inspectionAnswer(app: ReturnType<typeof createOmega>, prompt: string) {
  let previous: ReturnType<typeof unusableReply> | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const request = attempt === 0 ? prompt : `${prompt}\n${repositoryInput({ unusableFirstReply: previous?.text })}\nReconsider your previous reply. Answer with exactly one JSON object and nothing else.`;
    const responseState = { truncated: false };
    const answer = await app.runJson('inspector', request, { ...runOptions(), maxRepairs: 0, maxToolCalls: 12, includeRaw: true,
      onModelResponse(response) { responseState.truncated ||= response.truncation !== undefined; },
    });
    // Omega's parsed value can come from a quoted example, so validate the whole raw reply ourselves.
    const parsed = responseState.truncated ? undefined : parseInspection(answer.raw);
    if (parsed) return { parsed, traceId: answer.raw.traceId, withdrawn: previous?.withdrawn };
    previous = unusableReply(answer.raw, responseState.truncated);
  }
  throw new Error('Inspector output was unusable after one retry: expected exactly one complete JSON object matching the inspection schema');
}
