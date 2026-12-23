import { z } from 'zod';
import type { JsonObject } from '@future-agi/omega-core';

const text = z.string().trim().min(1).regex(/\S/u);
export const advisoryReaderSchema = z.object({ names: z.array(text).max(4) });
export const advisoryCheckerSchema = z.object({ changes: z.array(z.object({ name: text, fixes: z.boolean(), quote: z.string(), why: text })) });
export const orderSchema = z.object({ order: z.array(z.object({ name: text, why: text })) });
export const surveySchema = z.object({ groups: z.array(z.object({ risk: text, names: z.array(text) })) });
export const planSchema = z.object({ mustGo: z.array(text), mustStay: z.array(text), trap: text, files: z.array(text) });
export const inspectionSchema = z.discriminatedUnion('verdict', [
  z.object({ verdict: z.literal('no_objection') }).strict(),
  z.object({ verdict: z.literal('objection'), file: text, line: z.number().int().positive(), failingCase: text }).strict(),
]);
export const headlineSchema = z.object({ headline: text.max(140), sentence: text.max(240) });

export function jsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'output'): JsonObject {
  // Zod attaches a hidden Standard Schema adapter; Omega would use its output side instead of this JSON Schema.
  const result = structuredClone(z.toJSONSchema(schema, { target: 'draft-7', io }));
  Reflect.deleteProperty(result, '$schema');
  return result as JsonObject;
}
