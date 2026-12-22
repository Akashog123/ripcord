import type { DatabaseSync } from 'node:sqlite';

export const schemaVersion = 1;
const schema = `
CREATE TABLE shift (
 id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('live','drill')),
 base_commit TEXT NOT NULL, started TEXT NOT NULL, planned_end TEXT NOT NULL,
 ended TEXT, resumes INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER shift_immutable BEFORE UPDATE OF base_commit, planned_end, started, mode ON shift
 BEGIN SELECT RAISE(ABORT, 'Shift identity is immutable'); END;
CREATE TABLE work_item (
 key TEXT PRIMARY KEY, shift TEXT NOT NULL REFERENCES shift(id), name TEXT NOT NULL,
 title TEXT NOT NULL, payload TEXT NOT NULL, priority REAL NOT NULL, added TEXT NOT NULL,
 not_before TEXT, outcome TEXT, reason TEXT, closed TEXT, UNIQUE(shift,name)
);
CREATE TRIGGER item_closed BEFORE UPDATE ON work_item WHEN OLD.closed IS NOT NULL
 BEGIN SELECT RAISE(ABORT, 'Closed item is immutable'); END;
CREATE TABLE step_start (
 id INTEGER PRIMARY KEY, item TEXT NOT NULL REFERENCES work_item(key), epoch TEXT NOT NULL,
 step TEXT NOT NULL, time TEXT NOT NULL, counted INTEGER NOT NULL DEFAULT 1 CHECK(counted IN (0,1))
);
CREATE INDEX starts_lookup ON step_start(item,epoch,step);
CREATE TABLE spend (
 id TEXT PRIMARY KEY, item TEXT NOT NULL REFERENCES work_item(key),
 source TEXT NOT NULL CHECK(source IN ('omega','tirion')),
 reserved INTEGER NOT NULL CHECK(reserved >= 0), settled INTEGER CHECK(settled >= 0)
);
CREATE TABLE event (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL,
 shift TEXT NOT NULL REFERENCES shift(id), level TEXT NOT NULL, kind TEXT NOT NULL,
 item TEXT REFERENCES work_item(key), message TEXT NOT NULL, data TEXT NOT NULL
);
CREATE TRIGGER event_no_update BEFORE UPDATE ON event
 BEGIN SELECT RAISE(ABORT, 'Events are append-only'); END;
CREATE TRIGGER event_no_delete BEFORE DELETE ON event
 BEGIN SELECT RAISE(ABORT, 'Events are append-only'); END;
PRAGMA user_version = 1;
`;

export function migrate(database: DatabaseSync): void {
  const version = database.prepare('PRAGMA user_version').get()?.user_version;
  if (typeof version !== 'number' || version > schemaVersion) throw new Error('Unsupported ledger schema version');
  if (version === schemaVersion) return;
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec(schema);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
