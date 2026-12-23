import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createRedactor, type Redactor } from '../redact.js';
import { iso, parseJson, positiveInteger, redactJson, type Json } from './json.js';
import { migrate } from './schema.js';
import { BudgetExceeded, Unavailable } from './errors.js';

export interface Shift {
  id: string; mode: 'live' | 'drill'; baseCommit: string; started: string;
  plannedEnd: string; ended: string | null; resumes: number;
}
export interface WorkItem {
  key: string; shift: string; name: string; title: string; payload: Json;
  priority: number; added: string; notBefore: string | null;
  outcome: string | null; reason: string | null; closed: string | null;
}
export interface ItemCompletion {
  updates: readonly { key: string; payload: Json }[];
  events: readonly EventInput[];
}
export interface EventInput {
  shift: string; level: 'INFO' | 'WARN' | 'ERROR'; kind: string;
  item?: string; message: string; data?: Json;
}
export interface DurableEvent extends EventInput { sequence: number; time: string; data: Json }
export interface LedgerOptions {
  clock?: () => Date; outcomes: readonly string[]; redact?: Redactor;
  onEvent?: (event: DurableEvent) => void;
}
type Row = Record<string, import('node:sqlite').SQLOutputValue>;

function itemFrom(row: Row): WorkItem {
  return {
    key: String(row.key), shift: String(row.shift), name: String(row.name), title: String(row.title),
    payload: parseJson(String(row.payload)), priority: Number(row.priority), added: String(row.added),
    notBefore: nullable(row.not_before), outcome: nullable(row.outcome),
    reason: nullable(row.reason), closed: nullable(row.closed),
  };
}
function nullable(value: Row[string] | undefined): string | null { return value == null ? null : String(value); }

export class Ledger {
  readonly database: DatabaseSync;
  readonly redact: Redactor;
  private readonly clock: () => Date;
  private readonly held = new Set<string>();
  private inTransaction = false;
  private readonly listeners = new Set<(event: DurableEvent) => void>();

  private readonly options: LedgerOptions;
  constructor(file: string, options: LedgerOptions) {
    this.options = options;
    mkdirSync(dirname(file), { recursive: true });
    this.database = new DatabaseSync(file);
    this.redact = options.redact ?? createRedactor([]);
    this.clock = options.clock ?? (() => new Date());
    try {
      this.database.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON');
      migrate(this.database);
      this.database.exec('CREATE INDEX IF NOT EXISTS event_item_kind ON event(item,kind,sequence); CREATE INDEX IF NOT EXISTS event_shift_kind ON event(shift,kind,sequence)');
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  now(): string { return this.clock().toISOString(); }
  assertOutsideTransaction(): void {
    if (this.inTransaction) throw new Error('Journal calls cannot run inside ledger transactions');
  }
  transaction<T>(operation: () => T): T {
    this.assertOutsideTransaction();
    this.database.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    try {
      const result = operation();
      if (result instanceof Promise) throw new TypeError('Ledger transactions must be synchronous');
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      try { if (this.database.isTransaction) this.database.exec('ROLLBACK'); }
      catch { throw error; }
      throw error;
    } finally { this.inTransaction = false; }
  }
  private run(sql: string, ...values: SQLInputValue[]): void { this.database.prepare(sql).run(...values); }

  startShift(input: { id: string; mode: 'live' | 'drill'; baseCommit: string; plannedEnd: Date | string; settings?: Json }): Shift {
    const event = this.transaction(() => {
      this.run('INSERT INTO shift(id,mode,base_commit,started,planned_end) VALUES(?,?,?,?,?)',
        input.id, input.mode, input.baseCommit, this.now(), iso(input.plannedEnd));
      if (input.settings !== undefined) return this.insertEvent({ shift: input.id, kind: 'shift-started', level: 'INFO',
        message: 'Night settings recorded.', data: input.settings });
      return undefined;
    });
    if (event) this.notify(event);
    return this.requireShift(input.id);
  }
  requireShift(id: string): Shift {
    const row = this.database.prepare('SELECT * FROM shift WHERE id=?').get(id);
    if (!row) throw new Error('Unknown shift');
    return { id, mode: row.mode as Shift['mode'], baseCommit: String(row.base_commit), started: String(row.started),
      plannedEnd: String(row.planned_end), ended: nullable(row.ended), resumes: Number(row.resumes) };
  }
  resumeShift(id: string): Shift {
    this.run('UPDATE shift SET resumes=resumes+1 WHERE id=? AND ended IS NULL', id);
    return this.requireShift(id);
  }
  openShift(mode: Shift['mode']): Shift | undefined {
    const row = this.database.prepare('SELECT id FROM shift WHERE mode=? AND ended IS NULL ORDER BY started DESC LIMIT 1').get(mode);
    return row ? this.requireShift(String(row.id)) : undefined;
  }
  items(shift: string): WorkItem[] {
    return this.database.prepare('SELECT * FROM work_item WHERE shift=? ORDER BY priority DESC,added,key').all(shift).map(itemFrom);
  }
  updateItem(key: string, input: { payload?: Json; priority?: number }): void {
    const item = this.requireItem(key);
    const priority = input.priority ?? item.priority;
    if (!Number.isFinite(priority)) throw new RangeError('Invalid priority');
    this.run('UPDATE work_item SET payload=?,priority=? WHERE key=?',
      JSON.stringify(redactJson(input.payload === undefined ? item.payload : input.payload, this.redact)), priority, key);
  }
  onEvent(listener: (event: DurableEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  endShift(id: string): void { this.run('UPDATE shift SET ended=COALESCE(ended,?) WHERE id=?', this.now(), id); }

  addItem(input: { shift: string; name: string; title: string; payload: Json; priority?: number; notBefore?: Date | string }): WorkItem {
    const key = `${input.shift}/${input.name}`;
    if (!Number.isFinite(input.priority ?? 0)) throw new RangeError('Invalid priority');
    this.run('INSERT INTO work_item(key,shift,name,title,payload,priority,added,not_before) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING',
      key, input.shift, input.name, this.redact(input.title), JSON.stringify(redactJson(input.payload, this.redact)),
      input.priority ?? 0, this.now(), input.notBefore === undefined ? null : iso(input.notBefore));
    return this.requireItem(key);
  }
  requireItem(key: string): WorkItem {
    const row = this.database.prepare('SELECT * FROM work_item WHERE key=?').get(key);
    if (!row) throw new Error('Unknown item');
    return itemFrom(row);
  }
  openItems(shift?: string): WorkItem[] {
    return this.database.prepare('SELECT * FROM work_item WHERE closed IS NULL AND (? IS NULL OR shift=?) ORDER BY priority DESC,added,key')
      .all(shift ?? null, shift ?? null).map(itemFrom);
  }
  nextOpen(now: Date | string = this.now(), shift?: string): WorkItem | undefined {
    const time = iso(now);
    return this.openItems(shift).find(item => !this.held.has(item.key) && (item.notBefore === null || item.notBefore <= time));
  }
  holdItem(key: string): () => void {
    if (this.requireItem(key).closed !== null || this.held.has(key)) throw new Error('Item is not available');
    this.held.add(key);
    return () => { this.held.delete(key); };
  }
  postpone(key: string, until: Date | string, reason: string): void {
    this.run('UPDATE work_item SET not_before=?,reason=? WHERE key=? AND closed IS NULL', iso(until), this.redact(reason), key);
  }
  takeItem(key: string): WorkItem {
    this.run('UPDATE work_item SET not_before=NULL,reason=NULL WHERE key=? AND closed IS NULL', key);
    return this.requireItem(key);
  }
  closeItem(key: string, outcome: string, reason: string, outcomeEvent?: Pick<EventInput, 'level' | 'message' | 'data'>,
    completion?: ItemCompletion): void {
    if (!this.options.outcomes.includes(outcome)) throw new Error('Unknown outcome');
    const events = this.transaction(() => {
      const item = this.requireItem(key);
      if (item.closed !== null) {
        if (item.outcome === outcome) return [];
        return [this.insertEvent({ shift: item.shift, item: key, level: 'WARN', kind: 'already-closed',
          message: `Already closed as ${item.outcome ?? '-'}; requested ${outcome}`,
          data: { outcome: item.outcome, requestedOutcome: outcome } })];
      }
      for (const update of completion?.updates ?? []) this.updateItem(update.key, { payload: update.payload });
      this.run('UPDATE work_item SET outcome=?,reason=?,closed=? WHERE key=?', outcome, this.redact(reason), this.now(), key);
      const closed = this.insertEvent({ shift: item.shift, item: key, level: 'INFO', kind: 'closed', message: reason, data: { outcome } });
      const events = outcomeEvent ? [closed, this.insertEvent({ ...outcomeEvent, shift: item.shift, item: key, kind: 'outcome' })] : [closed];
      return [...events, ...(completion?.events ?? []).map(event => this.insertEvent(event))];
    });
    for (const event of events) this.notify(event);
  }
  private insertEvent(input: EventInput): DurableEvent {
    const time = this.now();
    const data = redactJson(input.data ?? null, this.redact);
    const message = this.redact(input.message);
    const saved = this.database.prepare('INSERT INTO event(time,shift,level,kind,item,message,data) VALUES(?,?,?,?,?,?,?)')
      .run(time, input.shift, input.level, this.redact(input.kind), input.item ?? null, message, JSON.stringify(data));
    return { ...input, message, kind: this.redact(input.kind), data, time, sequence: Number(saved.lastInsertRowid) };
  }
  private notify(event: DurableEvent): void {
    const { shift, item, sequence } = event;
    try {
      this.options.onEvent?.(event);
      for (const listener of this.listeners) listener(event);
    }
    catch {
      this.transaction(() => this.insertEvent({ shift, ...(item === undefined ? {} : { item }),
        level: 'WARN', kind: 'event-listener-failed', message: 'Event listener failed', data: { sequence } }));
    }
  }
  appendEvent(input: EventInput): DurableEvent {
    const event = this.transaction(() => this.insertEvent(input));
    this.notify(event);
    return event;
  }
  events(after = 0, filter: { shift?: string; item?: string; kind?: string; last?: boolean } = {}): DurableEvent[] {
    const clauses = ['sequence>?'];
    const values: SQLInputValue[] = [after];
    for (const key of ['shift', 'item', 'kind'] as const) {
      if (filter[key] !== undefined) { clauses.push(`${key}=?`); values.push(filter[key]); }
    }
    const order = filter.last ? 'DESC LIMIT 1' : 'ASC';
    return this.database.prepare(`SELECT * FROM event WHERE ${clauses.join(' AND ')} ORDER BY sequence ${order}`).all(...values).map(row => ({
      sequence: Number(row.sequence), time: String(row.time), shift: String(row.shift),
      level: row.level as EventInput['level'], kind: String(row.kind), message: String(row.message),
      data: parseJson(String(row.data)), ...(row.item === null ? {} : { item: String(row.item) }),
    }));
  }
  eventCount(item: string, kind: string): number {
    return Number(this.database.prepare('SELECT COUNT(*) AS n FROM event WHERE item=? AND kind=?').get(item, kind)?.n);
  }
  itemMicros(item: string): number {
    return Number(this.database.prepare('SELECT COALESCE(SUM(settled),0) AS n FROM spend WHERE item=?').get(item)?.n);
  }
  stepStarted(item: string, epoch: string, step: string): string | undefined {
    const row = this.database.prepare('SELECT time FROM step_start WHERE item=? AND epoch=? AND step=? ORDER BY id DESC LIMIT 1').get(item, epoch, step);
    return row ? String(row.time) : undefined;
  }
  recordStart(item: string, epoch: string, step: string): number {
    return Number(this.database.prepare('INSERT INTO step_start(item,epoch,step,time) VALUES(?,?,?,?)')
      .run(item, epoch, step, this.now()).lastInsertRowid);
  }
  hasStarted(item: string, epoch: string, step: string): boolean {
    return this.database.prepare('SELECT id FROM step_start WHERE item=? AND epoch=? AND step=? LIMIT 1').get(item, epoch, step) !== undefined;
  }
  discountStart(id: number): void { this.run('UPDATE step_start SET counted=0 WHERE id=?', id); }
  startsOf(item: string, epoch: string, step: string): number {
    return Number(this.database.prepare('SELECT COUNT(*) AS n FROM step_start WHERE item=? AND epoch=? AND step=? AND counted=1')
      .get(item, epoch, step)?.n);
  }
  spentMicros(shift: string): number {
    return Number(this.database.prepare('SELECT COALESCE(SUM(COALESCE(s.settled,s.reserved)),0) AS n FROM spend s JOIN work_item w ON w.key=s.item WHERE w.shift=?')
      .get(shift)?.n);
  }
  reserve(input: { id: string; item: string; source: 'omega' | 'tirion'; capMicros: number; budgetMicros: number }): void {
    positiveInteger(input.capMicros, 'cap');
    positiveInteger(input.budgetMicros, 'budget', 0);
    this.transaction(() => {
      const item = this.requireItem(input.item);
      const settled = Number(this.database.prepare('SELECT COALESCE(SUM(s.settled),0) AS n FROM spend s JOIN work_item w ON w.key=s.item WHERE w.shift=?')
        .get(item.shift)?.n);
      if (settled + input.capMicros > input.budgetMicros) throw new BudgetExceeded();
      if (this.spentMicros(item.shift) + input.capMicros > input.budgetMicros) {
        throw new Unavailable('Other work has reserved the rest of the budget', 60000);
      }
      this.run('INSERT INTO spend(id,item,source,reserved) VALUES(?,?,?,?)', input.id, input.item, input.source, input.capMicros);
    });
  }
  reservations(item: string, prefix: string): { id: string; reserved: number; settled: number | null }[] {
    return this.database.prepare('SELECT id,reserved,settled FROM spend WHERE item=? AND substr(id,1,?)=?')
      .all(item, prefix.length, prefix).map(row => ({ id: String(row.id), reserved: Number(row.reserved),
        settled: row.settled === null ? null : Number(row.settled) }));
  }
  settleOpen(shift: string): { count: number; micros: number } {
    const settled = this.transaction(() => {
      const rows = this.database.prepare('SELECT s.id,s.item,s.reserved FROM spend s JOIN work_item w ON w.key=s.item WHERE w.shift=? AND s.settled IS NULL')
        .all(shift);
      this.run('UPDATE spend SET settled=reserved WHERE settled IS NULL AND item IN (SELECT key FROM work_item WHERE shift=?)', shift);
      const events = rows.map(row => this.insertEvent({ shift, item: String(row.item), kind: 'cost-unknown', level: 'WARN',
        message: 'This run was cut off before it reported its cost.', data: { reservation: String(row.id) } }));
      return { count: rows.length, micros: rows.reduce((sum, row) => sum + Number(row.reserved), 0), events };
    });
    for (const event of settled.events) this.notify(event);
    return { count: settled.count, micros: settled.micros };
  }
  settle(id: string, actualMicros: number): void {
    positiveInteger(actualMicros, 'settlement', 0);
    this.transaction(() => {
      const row = this.database.prepare('SELECT settled FROM spend WHERE id=?').get(id);
      if (!row || row.settled !== null) throw new Error('Reservation missing or already settled');
      this.run('UPDATE spend SET settled=? WHERE id=?', actualMicros, id);
    });
  }
  close(): void { this.database.close(); }
  [Symbol.dispose](): void { this.close(); }
}
