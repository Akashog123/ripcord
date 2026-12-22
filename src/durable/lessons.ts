import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SqliteMemoryStore, type MemoryRecord } from '@future-agi/omega-core';
import { createRedactor, type Redactor } from '../redact.js';

export interface Lesson { id: string; text: string; files: string[] }
function stripControls(text: string): string { return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ''); }
function filesOf(record: MemoryRecord): string[] {
  const files = record.metadata?.files;
  return Array.isArray(files) ? files.filter((file): file is string => typeof file === 'string') : [];
}

export class Lessons {
  private pending: Promise<unknown> = Promise.resolve();
  private readonly store: SqliteMemoryStore;
  private readonly workspaceId: string;
  private readonly redact: Redactor;
  private constructor(store: SqliteMemoryStore, workspaceId: string, redact: Redactor) {
    this.store = store;
    this.workspaceId = workspaceId;
    this.redact = redact;
  }
  static async open(file = join('.ripcord', 'lessons.sqlite'), workspaceId = 'ripcord', redact: Redactor = createRedactor([])): Promise<Lessons> {
    mkdirSync(dirname(file), { recursive: true });
    return new Lessons(await SqliteMemoryStore.open(file, { ingestSeq: true }), workspaceId, redact);
  }
  remember(input: { key: string; files: readonly string[]; text: string }): Promise<Lesson> {
    const operation = this.pending.then(async () => {
      const records = await this.store.list('workspace', { identity: { workspaceId: this.workspaceId } });
      const key = stripControls(this.redact(input.key));
      const existing = records.find(record => record.metadata?.key === key);
      const record = existing ?? await this.store.put({
        kind: 'procedural', scope: 'workspace', workspaceId: this.workspaceId,
        content: stripControls(this.redact(input.text)).slice(0, 400), tags: [], importance: 1,
        metadata: { key, files: input.files.map(file => stripControls(this.redact(file))) },
      });
      return { id: record.id, text: stripControls(record.content).slice(0, 400), files: filesOf(record) };
    });
    this.pending = operation.catch(() => undefined);
    return operation;
  }
  async recall(files: readonly string[], limit = 3): Promise<Lesson[]> {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid lesson limit');
    await this.pending;
    const wanted = new Set(files.map(file => stripControls(this.redact(file))));
    const records = await this.store.list('workspace', { identity: { workspaceId: this.workspaceId } });
    return records.filter(record => filesOf(record).some(file => wanted.has(file)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || Number(b.metadata?.ingestSeq ?? 0) - Number(a.metadata?.ingestSeq ?? 0))
      .slice(0, Math.min(3, limit))
      .map(record => ({ id: record.id, text: stripControls(this.redact(record.content)).slice(0, 400), files: filesOf(record) }));
  }
  async close(): Promise<void> { await this.pending; this.store.close(); }
}
