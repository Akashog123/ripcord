import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class AlreadyRunningError extends Error {
  constructor() {
    super('Another Ripcord instance is already running');
    this.name = 'AlreadyRunningError';
  }
}

export class InstanceLock {
  #held = true;
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) { this.database = database; }

  assertHeld(): void {
    if (!this.#held) throw new Error('The instance lock has been released');
  }

  release(): void {
    if (!this.#held) return;
    this.database.exec('ROLLBACK');
    this.database.close();
    this.#held = false;
  }

  [Symbol.dispose](): void { this.release(); }
}

export function acquireInstanceLock(file: string): InstanceLock {
  mkdirSync(dirname(file), { recursive: true });
  const database = new DatabaseSync(file);
  try {
    database.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE');
    return new InstanceLock(database);
  } catch (error) {
    database.close();
    if (error instanceof Error && /locked|busy/iu.test(error.message)) throw new AlreadyRunningError();
    throw error;
  }
}
