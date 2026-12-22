import { z } from 'zod';
import type { Redactor } from '../redact.js';

export interface Usage { tokens: number; microDollars: number | null }
export interface GuardDenial { event: string; tool: string; target: string[]; decision: 'deny'; command?: string | undefined; workdir?: string | undefined }
export interface TirionResult {
  kind: 'finished' | 'refused' | 'budget' | 'timeout' | 'idle' | 'failed';
  sessionId: string | null;
  finalText: string;
  toolCalls: unknown[];
  denials: GuardDenial[];
  sandboxDegraded: boolean;
  lingering: boolean;
  usage: { run: Usage; session: Usage };
  durationMs: number;
}

const record = z.record(z.string(), z.unknown());
export function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const parsed = record.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}

export function bridgeLine(text: string): string | undefined {
  const value = jsonObject(text);
  return value?.stream === 'stdout' && typeof value.line === 'string' ? value.line : undefined;
}

export function ownSessionId(value: unknown): value is string {
  return typeof value === 'string' && /^sess_[a-f\d]+$/u.test(value);
}

function object(value: unknown): Record<string, unknown> {
  const parsed = record.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function foreignSession(id: unknown, expected: string | undefined): boolean {
  if (id === undefined) return false;
  return typeof id !== 'string' || id !== expected;
}

export class TirionStream {
  private id: string | undefined;
  private active = false;
  private classification = 'failure';
  private readonly text: string[] = [];
  private readonly costs: Record<string, unknown> = {};
  private readonly calls: unknown[] = [];

  accept(line: string): void {
    const event = jsonObject(bridgeLine(line) ?? '');
    if (!event) return;
    const data = object(event.data);
    if (event.type === 'stream_header') {
      if (this.id === undefined && ownSessionId(data.session_id)) this.id = data.session_id;
      this.active = this.id !== undefined && data.session_id === this.id;
      return;
    }
    if (!this.active || [event.session_id, data.session_id].some(id => foreignSession(id, this.id))) return;
    this.event(event, data);
  }

  private event(event: Record<string, unknown>, data: Record<string, unknown>): void {
    if (event.type === 'text_delta' && typeof event.data === 'string') this.text.push(event.data);
    if (event.type === 'tool_call_started') this.calls.push(data);
    if (event.type === 'completed' && data.cost != null) this.costs.turn = data.cost;
    if (event.type === 'session_usage' && data.cost != null) this.costs.session = data.cost;
    if (event.type === 'completed' || event.type === 'run_outcome') {
      const status = object(data.outcome).status;
      this.classification = typeof status === 'string' ? status : 'failure';
      if (status === 'completed') this.classification = 'success';
    }
  }

  usage(): Record<string, unknown> { return { ...this.costs }; }

  result(): Record<string, unknown> {
    return this.id === undefined ? {} : { session_id: this.id, exit_classification: this.classification,
      final_text: this.text.join(''), usage: { ...this.costs }, tool_calls: [...this.calls] };
  }
}

export function resultObject(file: string, output: string, streamed: Record<string, unknown> = {}): Record<string, unknown> {
  const fromFile = jsonObject(file);
  if (ownSessionId(fromFile?.session_id)) return fromFile;
  if (ownSessionId(streamed.session_id)) return streamed;
  const stream = new TirionStream();
  for (const line of output.split(/\r?\n/u)) stream.accept(line);
  const result = stream.result();
  return ownSessionId(result.session_id) ? result : streamed;
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function usage(value: unknown): Usage {
  const parsed = record.safeParse(value);
  const data = parsed.success ? parsed.data : {};
  const total = number(data.total_tokens) || number(data.input_tokens) + number(data.output_tokens);
  const cost = data.estimated_usd_micros;
  return { tokens: total, microDollars: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null };
}

export function resultUsage(value: unknown, resume = false): TirionResult['usage'] {
  const parsed = record.safeParse(value);
  const data = parsed.success ? parsed.data : {};
  return { run: usage(data.turn ?? (resume ? undefined : data.session)), session: usage(data.session) };
}

export function rememberUsage(previous: TirionResult['usage'], next: TirionResult['usage']): TirionResult['usage'] {
  return {
    run: { ...next.run, microDollars: next.run.microDollars ?? previous.run.microDollars },
    session: { ...next.session, microDollars: next.session.microDollars ?? previous.session.microDollars },
  };
}

export function finalText(data: Record<string, unknown>, redact: Redactor): string {
  const text = data.final_text ?? data.finalText ?? data.result ?? data.text;
  return redact(typeof text === 'string' ? text : '').slice(0, 4000);
}

export function resultKind(classification: unknown): TirionResult['kind'] {
  if (classification === 'success' || classification === 'incomplete') return 'finished';
  if (classification === 'permission_fail') return 'refused';
  if (classification === 'budget_cap') return 'budget';
  return 'failed';
}

export function guardCalls(text: string, redact: Redactor): Record<string, unknown>[] {
  return text.split('\n').flatMap(line => {
    const value = jsonObject(redact(line));
    return value ? [value] : [];
  });
}

export function guardDenials(text: string, redact: Redactor): GuardDenial[] {
  const schema = z.object({ event: z.string(), tool: z.string(), target: z.array(z.string()), decision: z.literal('deny'), command: z.string().optional(), workdir: z.string().optional() });
  return text.split('\n').flatMap(line => {
    const value = schema.safeParse(jsonObject(redact(line)));
    return value.success ? [value.data] : [];
  });
}
