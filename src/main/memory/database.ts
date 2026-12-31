// SPDX-License-Identifier: MPL-2.0
import type { DatabaseSync } from 'node:sqlite';

const application = 0x4c554e41; // LUNA
const schema = `
  CREATE TABLE state (epoch INTEGER NOT NULL) STRICT;
  INSERT INTO state VALUES (0);
  CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    ref TEXT NOT NULL UNIQUE,
    evidence TEXT NOT NULL,
    at INTEGER NOT NULL,
    offsetMinutes INTEGER NOT NULL,
    day TEXT NOT NULL,
    expires INTEGER NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL,
    entity TEXT,
    relatedId TEXT REFERENCES memories(id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX bySource ON memories(source, at DESC);
  CREATE INDEX byDay ON memories(source, day, at DESC);
  CREATE INDEX byRelation ON memories(relatedId);
  CREATE INDEX byExpiry ON memories(expires);
  CREATE TABLE forgotten (ref TEXT PRIMARY KEY) STRICT;
  PRAGMA application_id = ${application};
  PRAGMA user_version = 1;
`;

// A v1 entry does not identify a conversation. Leave it unassigned rather
// than guessing from the active model, current transcript or creation date.
const management = `
  ALTER TABLE memories ADD COLUMN threadId TEXT;
  ALTER TABLE memories ADD COLUMN muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0,1));
  ALTER TABLE memories ADD COLUMN corrected INTEGER NOT NULL DEFAULT 0 CHECK (corrected IN (0,1));
  CREATE INDEX byThread ON memories(threadId) WHERE threadId IS NOT NULL;
  CREATE INDEX byTime ON memories(at DESC);
  UPDATE state SET epoch = epoch + 1;
  PRAGMA user_version = 2;
`;

// The complete text, annotation and both favorites live in one row. A single
// withdrawn piece of evidence invalidates the entire page, including links to
// all the other contributors. This also runs for cascading deletes on plans.
const journal = `
  ALTER TABLE memories ADD COLUMN imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0,1));
  CREATE TABLE front_page (
    id INTEGER PRIMARY KEY CHECK (id = 1), content TEXT NOT NULL
  ) STRICT;
  CREATE TABLE journal (
    id TEXT PRIMARY KEY,
    day TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('diary', 'essay')),
    title TEXT NOT NULL, body TEXT NOT NULL,
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1)),
    lunaFavorite INTEGER NOT NULL CHECK (lunaFavorite IN (0,1)),
    note TEXT NOT NULL DEFAULT '',
    UNIQUE (day, mode)
  ) STRICT;
  CREATE TABLE journal_sources (
    pageId TEXT REFERENCES journal(id) ON DELETE CASCADE NOT NULL,
    memoryId TEXT REFERENCES memories(id) ON DELETE CASCADE NOT NULL,
    PRIMARY KEY(pageId, memoryId)
  ) STRICT;
  CREATE INDEX byEvidence ON journal_sources(memoryId);
  CREATE TABLE deleted_pages(
    day TEXT NOT NULL, mode TEXT NOT NULL, explicit INTEGER NOT NULL, PRIMARY KEY(day, mode)
  ) STRICT;
  CREATE TRIGGER remove_page BEFORE DELETE ON memories BEGIN
    INSERT OR IGNORE INTO deleted_pages SELECT day, mode, 0 FROM journal
      WHERE id IN (SELECT pageId FROM journal_sources WHERE memoryId = OLD.id);
    DELETE FROM journal WHERE id IN (SELECT pageId FROM journal_sources WHERE memoryId = OLD.id);
  END;
  CREATE TRIGGER revise_page AFTER UPDATE OF summary, corrected ON memories
  WHEN OLD.summary <> NEW.summary OR OLD.corrected <> NEW.corrected BEGIN
    INSERT OR IGNORE INTO deleted_pages SELECT day, mode, 0 FROM journal
      WHERE id IN (SELECT pageId FROM journal_sources WHERE memoryId = OLD.id);
    DELETE FROM journal WHERE id IN (SELECT pageId FROM journal_sources WHERE memoryId = OLD.id);
  END;
  UPDATE state SET epoch = epoch + 1;
  PRAGMA user_version = 3;
`;

// Keep local privacy decisions even across a replacement and its rollback.
const recovery = `
  ALTER TABLE state ADD COLUMN clearedAt INTEGER NOT NULL DEFAULT -1;
  CREATE TABLE retention_caps(ref TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
  CREATE TRIGGER retention_limit AFTER UPDATE OF expires ON memories WHEN NEW.expires < OLD.expires BEGIN
    INSERT INTO retention_caps VALUES (NEW.ref, NEW.expires) ON CONFLICT(ref)
      DO UPDATE SET expires = min(excluded.expires, expires);
  END;
  CREATE TRIGGER forget_expiry AFTER INSERT ON forgotten BEGIN
    DELETE FROM retention_caps WHERE ref = NEW.ref;
  END;
  UPDATE state SET epoch = epoch + 1;
  PRAGMA user_version = 4;
`;

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // Earlier embedded SQLite bindings do not expose isTransaction. A
    // failing statement may already have rolled back the whole transaction.
    try { db.exec('ROLLBACK'); } catch { /* Preserve the original error. */ }
    throw error;
  }
}

export function databaseVersion(db: DatabaseSync) {
  const app = db.prepare('PRAGMA application_id').get()?.application_id;
  const version = db.prepare('PRAGMA user_version').get()?.user_version;
  if (!app && !version && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) return 0;
  if (app !== application || (version !== 1 && version !== 2 && version !== 3 && version !== 4))
    throw Error('无法识别共同记忆版本');
  return version;
}

// No native dependency or import at application startup. Unknown stores are
// never reset or backed up automatically, even when the header is damaged.
export function openDatabase(file: string, preview = false) {
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: preview });
  try {
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY');
    const version = databaseVersion(db), fresh = version === 0;
    if (preview) return db;
    db.exec('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON');
    if (version !== 4) transaction(db, () => {
      if (fresh) db.exec(schema);
      if (fresh || version === 1) db.exec(management);
      if (fresh || version === 1 || version === 2) db.exec(journal);
      db.exec(recovery);
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
