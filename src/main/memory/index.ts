// SPDX-License-Identifier: MPL-2.0
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, statSync } from 'node:fs';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { JournalMode, JournalView } from '../../shared/journal';
import { memorySources, type MemoryPolicy, type MemorySource, type SourcePolicy } from '../../shared/memory-policy';
import { taskExcerpt } from '../work-context';
import { damaged, empty, fileStamp, inspectArchive, plan, recover, replace, validateArchive, type ArchiveSummary } from './archive';
import { databaseVersion, openDatabase, transaction } from './database';
import { available, editJournal, pendingDays, readDiary, readJournal, writePage, type LocalEdit, type NewPage } from './journal-store';
import { knownSceneOrigin } from './scenes';

type Policy = (source: MemorySource) => Omit<SourcePolicy, 'share'>;
const dayMs = 86_400_000;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const kinds = ['statement', 'event', 'habit', 'plan', 'result', 'inference', 'hypothesis',
  'roleplay', 'feeling', 'wish'] as const;

// Main process only. Allocate an opaque, stable UUID for each original evidence
// fragment, never a path, quotation, transcript or ID supplied by a model.
export interface MemoryOrigin {
  source: MemorySource;
  ref: string;
  threadId?: string;
  imported?: boolean;
  at: number;
  offsetMinutes: number; // UTC+8 = 480. Preserve the date at the time of the event.
  evidence: 'user' | 'observed' | 'aggregate';
  temporary?: boolean;
  excluded?: boolean;
  noRecord?: boolean;
}
export interface MemoryEntry {
  kind: typeof kinds[number];
  summary: string;
  entity?: string;
  relatedId?: string;
}
type Ticket = Readonly<MemoryOrigin & { issued: number; epoch: number; days: number }>;
export type MemoryRecord = Omit<MemoryOrigin, 'temporary' | 'excluded' | 'noRecord'> & {
  id: string; day: string; expires: number; kind: MemoryEntry['kind']; summary: string;
  entity: string | null; relatedId: string | null;
  muted?: boolean; corrected?: boolean;
};
interface Search {
  source: MemorySource;
  id?: string;
  kind?: MemoryEntry['kind'];
  day?: string;
  keyword?: string;
  terms?: string[];
  entity?: string;
  relatedId?: string;
  limit?: number;
}

function records(rows: Record<string, unknown>[]): MemoryRecord[] {
  return rows.map(({ threadId, muted, corrected, imported, ...row }) => ({
    ...row, ...(threadId ? { threadId } : {}), muted: muted === 1, corrected: corrected === 1, imported: imported === 1,
  } as MemoryRecord));
}

// Store opaque replay markers for the whole branch before foreign keys remove
// it. Retrying an old extraction must not recreate a corrected/forgotten fact.
function removeBranch(db: DatabaseSync, by: 'id' | 'threadId' | 'relatedId', id: string) {
  db.prepare(`WITH RECURSIVE removed(id, ref) AS (
    SELECT id, ref FROM memories WHERE ${by} = ?
    UNION SELECT m.id, m.ref FROM memories m JOIN removed r ON m.relatedId = r.id
  ) INSERT OR IGNORE INTO forgotten SELECT ref FROM removed`).run(id);
  return !!db.prepare(`DELETE FROM memories WHERE ${by} = ?`).run(id).changes;
}

function clampRetention(db: DatabaseSync, days: (source: MemorySource) => number) {
  const clamp = db.prepare('UPDATE memories SET expires = at + ? WHERE source = ? AND expires > at + ?');
  let changed = false;
  for (const source of memorySources) {
    const duration = days(source) * dayMs;
    if (duration && clamp.run(duration, source, duration).changes) changed = true;
  }
  return changed;
}

function expireRows(db: DatabaseSync, now: number) {
  if (!db.prepare('SELECT 1 FROM memories WHERE expires <= ? LIMIT 1').get(now)) return false;
  db.prepare(`WITH RECURSIVE expired(id,ref) AS (
    SELECT id, ref FROM memories WHERE expires <= ?
    UNION SELECT m.id, m.ref FROM memories m JOIN expired e ON m.relatedId = e.id
  ) INSERT OR IGNORE INTO forgotten SELECT ref FROM expired`).run(now);
  db.prepare('DELETE FROM memories WHERE expires <= ?').run(now);
  return true;
}

function nextExpiry(db: DatabaseSync) {
  const next = db.prepare('SELECT min(expires) AS t FROM memories').get()?.t;
  return typeof next === 'number' ? next : null;
}

function evidenceAllowed({ source, evidence }: MemoryOrigin) {
  if (source === 'chat' || source === 'manual') return evidence === 'user';
  if (source === 'schedule' || source === 'workBrief' || source === 'agyBrief') return evidence === 'observed';
  if (source === 'activity' || source === 'time') return evidence === 'observed' || evidence === 'aggregate';
  // Never keep individual touches, play histories or a stream of work events.
  return evidence === 'aggregate';
}

function safe(value: string, max: number) {
  return typeof value === 'string' && value.length <= max &&
    taskExcerpt(value) === value.normalize('NFKC') && !/不要记录|不要记住|别记|不许记|不外传|仅限本机/.test(value);
}

function validOrigin(origin: MemoryOrigin, issued: number, days: number) {
  const { ref, threadId, at, offsetMinutes } = origin;
  return days > 0 && !origin.temporary && !origin.excluded && !origin.noRecord && evidenceAllowed(origin) &&
    (threadId === undefined || (origin.source === 'chat' && typeof threadId === 'string' && uuid.test(threadId))) &&
    typeof ref === 'string' && uuid.test(ref) && Number.isSafeInteger(offsetMinutes) &&
    Math.abs(offsetMinutes) <= 840 && Number.isSafeInteger(at) && at >= 0 &&
    at <= issued && issued < at + days * dayMs;
}

// The caller holds a transaction, validates the evidence and prunes expired rows.
// History imports and live turns have identical provenance and expiry semantics.
function insertMemory(db: DatabaseSync, origin: MemoryOrigin, days: number, entry: MemoryEntry, now: number) {
  const { source, ref, evidence, at, offsetMinutes, threadId } = origin;
  const { summary, entity, kind, relatedId } = entry;
  const limit = db.prepare('SELECT expires FROM retention_caps WHERE ref = ?').get(ref)?.expires;
  const expires = Math.min(at + days * dayMs, typeof limit === 'number' ? limit : Infinity);
  if (expires <= now || (expires - at) % dayMs) return;
  if (db.prepare('SELECT 1 FROM forgotten WHERE ref = ?').get(ref)) return;
  // A reference never grants access to another source. A plan does not
  // become a result on its due date, and a feeling cannot support a result.
  let muted = 0;
  if (relatedId) {
    const parent = db.prepare('SELECT kind, muted FROM memories WHERE id = ? AND source = ? AND at <= ?')
      .get(relatedId, source, at);
    if (!parent || (kind === 'result' && parent.kind !== 'plan')) return;
    if (parent.muted === 1) muted = 1;
  }
  const day = new Date(at + offsetMinutes * 60_000).toISOString().slice(0, 10);
  const key = randomUUID();
  const inserted = db.prepare(`INSERT INTO memories
    (id, source, ref, evidence, at, offsetMinutes, day, expires, kind, summary, entity, relatedId, threadId, muted, imported)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(ref) DO NOTHING`)
    .run(key, source, ref, evidence, at, offsetMinutes, day, expires, kind, summary,
      entity ?? null, relatedId ?? null, threadId ?? null, muted, origin.imported ? 1 : 0);
  return inserted.changes ? key : undefined;
}

function validEntry(ticket: MemoryOrigin, entry: MemoryEntry) {
  const { kind, summary, entity, relatedId } = entry;
  if (!kinds.includes(kind) || !safe(summary, 96) ||
      (entity !== undefined && !safe(entity, 24)) ||
      (relatedId !== undefined && !uuid.test(relatedId))) return false;
  if (ticket.evidence === 'aggregate') return kind === 'habit';
  if (ticket.source === 'schedule') return kind === 'plan';
  if (kind === 'event') return ticket.evidence === 'observed';
  if (kind === 'result') return ticket.evidence === 'user' && !!relatedId;
  return ticket.evidence === 'user' || kind === 'plan';
}

function checkedArchive(data: unknown) {
  return validateArchive(data, row => {
    const origin = { ...row, threadId: row.threadId ?? undefined };
    return validOrigin(origin, row.at, 36500) && validEntry(origin, {
      kind: row.kind, summary: row.summary, entity: row.entity ?? undefined, relatedId: row.relatedId ?? undefined,
    });
  });
}

class RemovalFailure extends Error {}

function importable(origins: MemoryOrigin[], now: number, days: number, db?: DatabaseSync) {
  const seen = new Set<string>();
  const known = db?.prepare('SELECT 1 FROM memories WHERE ref = ? UNION ALL SELECT 1 FROM forgotten WHERE ref = ? LIMIT 1');
  const expired = db && databaseVersion(db) >= 4 && db.prepare('SELECT 1 FROM retention_caps WHERE ref = ? AND expires <= ?');
  return origins.map(origin => {
    if (origin.source !== 'chat' || origin.evidence !== 'user' || !validOrigin(origin, now, days) ||
        seen.has(origin.ref) || known?.get(origin.ref, origin.ref) || (expired && expired.get(origin.ref, now))) return false;
    seen.add(origin.ref);
    return true;
  });
}

// No model identity, implicit import or chat-history access. Reads stay local.
// Before sharing even one result the caller must check purpose and destination.
export class SharedMemory {
  onJournalPruned?: () => void;
  beforeArchiveRemoval?: () => void;
  onArchiveChange?: (destructive: boolean) => void;
  private damagedPreview?: string;
  private failed = false;
  private db?: DatabaseSync;
  private tickets = new WeakSet<Ticket>();
  private snapshots = new WeakMap<MemoryRecord, { id: string; epoch: number }>();
  private expiry?: NodeJS.Timeout;
  private stopped = false;

  constructor(private readonly file: string, private readonly policy: Policy,
              private readonly now = Date.now) {}

  private days(source: MemorySource) {
    if (!memorySources.includes(source)) return 0;
    const p = this.policy(source);
    return p?.perceive === true && p.remember === true && Number.isSafeInteger(p.days) &&
      p.days > 0 && p.days <= 36500 ? p.days : 0;
  }

  private open(create = false) {
    if (this.stopped) return;
    if (!this.db) {
      try {
        if (!create && !statSync(this.file, { throwIfNoEntry: false })) return;
        this.db = openDatabase(this.file);
        this.refresh(this.db);
      } catch (error) {
        this.close(); // Missing SQLite, damaged file or future schema: fail closed.
        this.failed = true;
        if (error instanceof RemovalFailure) throw error;
      }
    }
    return this.db;
  }

  archive() {
    if (this.stopped && !this.failed) throw Error('档案已关闭。');
    const now = this.now();
    const local = inspectArchive(this.file, this.db, now);
    return checkedArchive(plan(empty(now), local.data, now, s => this.days(s)).data);
  }

  previewArchive(value: unknown): ArchiveSummary {
    this.damagedPreview = undefined;
    if (this.stopped && !this.failed) throw Error('档案已关闭。');
    const incoming = checkedArchive(value), now = this.now();
    let local;
    try { local = inspectArchive(this.file, this.db, now); }
    catch (error) {
      if (!damaged(error)) throw error;
      const summary = plan(empty(now), incoming, now, s => this.days(s)).summary;
      this.damagedPreview = fileStamp(this.file) + createHash('sha256').update(JSON.stringify(incoming)).digest('hex');
      return { ...summary, damaged: true };
    }
    return plan(local, incoming, now, s => this.days(s)).summary;
  }

  restoreArchive(value: unknown): ArchiveSummary {
    if (this.stopped && !this.failed) throw Error('档案已关闭。');
    const incoming = checkedArchive(value), now = this.now();
    const preview = this.damagedPreview;
    this.damagedPreview = undefined;
    let result: ArchiveSummary | undefined;
    try { inspectArchive(this.file, this.db, now); }
    catch (error) {
      if (!preview || !damaged(error)) throw error;
      const stamp = fileStamp(this.file);
      if (preview !== stamp + createHash('sha256').update(JSON.stringify(incoming)).digest('hex'))
        throw Error('请重新预览。');
      this.close();
      this.failed = true;
      result = recover(this.file, stamp, incoming, now, s => this.days(s));
    }
    if (preview && !result) throw Error('请重新预览。');
    const db = this.db ??= openDatabase(this.file);
    result ??= replace(db, incoming, now, s => this.days(s));
    this.tickets = new WeakSet();
    this.snapshots = new WeakMap();
    this.stopped = this.failed = false;
    this.schedule(db);
    return result;
  }

  private refresh(db: DatabaseSync) {
    this.change(db, 'remove', () => clampRetention(db, source => this.days(source)));
    this.schedule(db);
  }

  // Called inside the store's backup guard, before publishing new settings.
  // Retain the shorter limit even on a cold start, while the source is off,
  // or when extending a limit saved by a build that never opened the database.
  withRetention(next: MemoryPolicy, save: () => void) {
    if (this.stopped) throw Error('暂时无法更新本机记忆的保存期限。');
    const active = this.db;
    if (!active) {
      const file = lstatSync(this.file, { throwIfNoEntry: false });
      if (!file) return save();
      if (!file.isFile()) throw Error('无法确认本机记忆文件。');
    }
    const db = active ?? openDatabase(this.file);
    let pruned = false;
    let deadline: number | null = null;
    try {
      transaction(db, () => {
        if (databaseVersion(db) !== 4) throw Error('无法确认本机记忆版本。');
        const changed = clampRetention(db, source => {
          const before = this.policy(source)?.days, after = next[source]?.days;
          if (before === after) return 0;
          if (![before, after].every(n => Number.isSafeInteger(n) && n >= 1 && n <= 36500))
            throw Error('保存期限无效。');
          return Math.min(before, after);
        });
        if (changed) pruned = expireRows(db, this.now());
        db.exec('UPDATE state SET epoch = epoch + 1');
        if (active) deadline = nextExpiry(db);
        save(); // A failed settings write rolls the SQLite transaction back.
      });
    } finally { if (!active) db.close(); }
    if (active) this.schedule(active, deadline);
    this.tickets = new WeakSet();
    this.snapshots = new WeakMap();
    if (pruned && this.onJournalPruned) queueMicrotask(() => {
      if (!this.stopped) this.onJournalPruned?.();
    });
  }

  // Keep the purge inside the transaction. A failed purge cannot leave a
  // committed deletion with a stale automatic backup still on disk.
  private change<T>(db: DatabaseSync, mode: 'read' | 'add' | 'remove', run: () => T): T {
    let pruned = false;
    const value = transaction(db, () => {
      pruned = expireRows(db, this.now());
      const result = run();
      if (mode === 'remove' && result) pruned = expireRows(db, this.now()) || pruned;
      if (pruned || (mode === 'remove' && result)) {
        try { this.beforeArchiveRemoval?.(); }
        catch { throw new RemovalFailure('未能移除旧备份，本次更改已取消。'); }
      }
      return result;
    });
    if (pruned && this.onJournalPruned) queueMicrotask(() => {
      if (!this.stopped) this.onJournalPruned?.();
    });
    if (pruned || (mode !== 'read' && value)) this.onArchiveChange?.(pruned || mode === 'remove');
    return value;
  }

  private prune(db: DatabaseSync) {
    if (db.prepare('SELECT 1 FROM memories WHERE expires <= ? LIMIT 1').get(this.now()))
      this.change(db, 'read', () => undefined);
  }

  private schedule(db: DatabaseSync, next = nextExpiry(db)) {
    clearTimeout(this.expiry);
    if (next === null) return;
    this.expiry = setTimeout(() => {
      try { this.prune(db); this.schedule(db); } catch { this.close(); }
    }, Math.min(dayMs, Math.max(1, next - this.now())));
    this.expiry.unref();
  }

  begin(origin: MemoryOrigin): Ticket | undefined {
    const { source, ref, threadId, at, offsetMinutes, evidence } = origin;
    const issued = this.now(), days = this.days(source);
    if (origin.imported || !validOrigin(origin, issued, days)) return;
    const db = this.open(true);
    // Skip both reprocessed and forgotten fragments before scheduling work.
    // A second check at commit handles concurrent processing and deletion.
    const permit = db?.prepare(`SELECT epoch, (SELECT expires FROM retention_caps WHERE ref = ?) AS cap FROM state
      WHERE NOT EXISTS (SELECT 1 FROM memories WHERE ref = ?)
        AND NOT EXISTS (SELECT 1 FROM forgotten WHERE ref = ?)`).get(ref, ref, ref);
    const epoch = permit?.epoch;
    if (typeof permit?.cap === 'number' && permit.cap <= issued) return;
    if (typeof epoch !== 'number') return;
    const ticket = Object.freeze({ source, ref, threadId, at, offsetMinutes, evidence, issued, days, epoch });
    this.tickets.add(ticket);
    return ticket;
  }

  commit(ticket: Ticket, entry: MemoryEntry): string | undefined {
    const db = this.db;
    if (!db || !this.tickets.delete(ticket) || !validEntry(ticket, entry)) return;
    const { source, at, issued } = ticket;
    const id = this.change(db, 'add', () => {
      const now = this.now();
      const expires = at + ticket.days * dayMs;
      if (now < issued || now >= issued + 300_000 || now >= expires || this.days(source) !== ticket.days ||
          db.prepare('SELECT epoch FROM state').get()?.epoch !== ticket.epoch) return;
      return insertMemory(db, ticket, ticket.days, entry, now);
    });
    if (id) this.schedule(db);
    return id;
  }

  search(query: Search): MemoryRecord[] {
    const days = this.days(query.source);
    if (!days) return [];
    const db = this.open();
    if (!db) return [];
    this.prune(db);
    const now = this.now();
    const clauses = ['source = ?', 'at <= ?', 'at > ?', 'expires > ?'];
    const args: SQLInputValue[] = [query.source, now, now - days * dayMs, now];
    for (const field of ['id', 'kind', 'day', 'entity', 'relatedId'] as const) {
      const value = query[field];
      if (value !== undefined) { clauses.push(field + ' = ?'); args.push(value); }
    }
    if (query.keyword !== undefined) {
      clauses.push('instr(summary, ?) > 0');
      args.push(query.keyword);
    }
    if (query.terms) {
      const terms = query.terms.filter(Boolean).slice(0, 16);
      if (!terms.length) return [];
      clauses.push('(' + terms.map(() => "instr(lower(summary || ' ' || ifnull(entity,'')), ?) > 0").join(' OR ') + ')');
      args.push(...terms);
    }
    const limit = query.limit ?? 8;
    if (!Number.isSafeInteger(limit) || limit < 1) return [];
    args.push(Math.min(limit, 32));
    const order = query.terms ? 'corrected DESC, at DESC, rowid DESC' : 'at DESC, rowid DESC';
    const rows = records(db.prepare(`SELECT * FROM memories WHERE ${clauses.join(' AND ')} ORDER BY ${order} LIMIT ?`)
      .all(...args)).filter(knownSceneOrigin);
    const epoch = db.prepare('SELECT epoch FROM state').get()?.epoch;
    if (typeof epoch === 'number') for (const row of rows) this.snapshots.set(row, { id: row.id, epoch });
    return rows;
  }

  // Preview must not open the writable store: opening it can create a file,
  // migrate an old database, shorten retention or prune expired records.
  canImport(origins: MemoryOrigin[]): boolean[] {
    const days = this.days('chat');
    if (!days || this.stopped || !origins.length) return origins.map(() => false);
    let reader: DatabaseSync | undefined;
    try {
      if (!this.db && statSync(this.file, { throwIfNoEntry: false })) reader = openDatabase(this.file, true);
      return importable(origins, this.now(), days, this.db ?? reader);
    } finally { reader?.close(); }
  }

  // Confirmation is a separate action. The controller binds it to the preview
  // and conversation; recheck the entire selected batch under one write lock.
  importChat(items: { origin: MemoryOrigin; entry: MemoryEntry }[]): boolean {
    if (!items.length || items.length > 100 || !items.every(({ origin, entry }) =>
      ['statement', 'plan', 'wish'].includes(entry.kind) && entry.relatedId === undefined &&
      validEntry(origin, entry))) return false;
    const origins = items.map(item => item.origin);
    if (!importable(origins, this.now(), this.days('chat')).every(Boolean)) return false;
    const db = this.open(true);
    if (!db) return false;
    const written = this.change(db, 'add', () => {
      const days = this.days('chat'), now = this.now();
      if (!importable(origins, now, days, db).every(Boolean)) return false;
      for (const { origin, entry } of items) {
        if (!insertMemory(db, { ...origin, imported: true }, days, entry, now)) throw Error('未能完整导入所选经历。');
      }
      return true;
    });
    if (written) this.schedule(db);
    return written;
  }

  // Compare month/day locally. Neither the dedication nor a label is returned.
  anniversary(day: string) {
    if (!this.policy('time').perceive) return false;
    const row = this.open()?.prepare('SELECT content FROM front_page WHERE id=1').get();
    if (typeof row?.content !== 'string') return false;
    const front = JSON.parse(row.content) as import('../../shared/journal').FrontPage;
    return [front.met, ...front.dates.map(item => item.day)]
      .some(date => date && date <= day && date.slice(5) === day.slice(5));
  }

  journalView(offset = 0): JournalView {
    const db = this.open();
    if (this.stopped) throw Error('暂时无法读取本机手账。');
    if (!db || !Number.isSafeInteger(offset) || offset < 0) return { entries: [] };
    this.prune(db);
    return readJournal(db, offset);
  }

  journalEdit(action: LocalEdit): boolean {
    const db = this.open(action.type === 'front');
    if (!db) return false;
    const replacing = action.type === 'delete' ||
      (action.type === 'front' && db.prepare('SELECT 1 FROM front_page').get()) ||
      (action.type === 'note' && typeof action.id === 'string' &&
        db.prepare("SELECT 1 FROM journal WHERE id = ? AND note <> ''").get(action.id));
    return this.change(db, replacing ? 'remove' : 'add', () => editJournal(db, action));
  }

  private sourceCutoffs(sources: MemorySource[], now: number) {
    const cutoffs: [MemorySource, number][] = [];
    for (const source of new Set(sources)) {
      const days = this.days(source);
      if (days) cutoffs.push([source, now - days * dayMs]);
    }
    return cutoffs;
  }

  // A local preference can outlive any number of unrelated keyword hits.
  // Stream only eligible instructions, newest first, without a recall limit.
  *habitCandidates(sources: ('chat' | 'manual')[], terms: string[]) {
    const now = this.now();
    const cutoffs = this.sourceCutoffs(sources, now);
    if (!cutoffs.length || !terms.length) return;
    const db = this.open();
    if (!db) return;
    this.prune(db);
    const scope = cutoffs.map(() => '(source = ? AND at > ?)').join(' OR ');
    const matches = terms.map(() => 'instr(summary, ?) > 0').join(' OR ');
    const query = db.prepare(`SELECT summary FROM memories
      WHERE (${scope}) AND at <= ? AND expires > ? AND muted = 0 AND evidence = 'user'
        AND kind IN ('statement','wish') AND (${matches}) ORDER BY at DESC, rowid DESC`);
    for (const row of query.iterate(...cutoffs.flat(), now, now, ...terms)) yield String(row.summary);
  }

  journalDays(sources: MemorySource[], mode: JournalMode, before: string, limit = 10): string[] {
    const now = this.now();
    const cutoffs = this.sourceCutoffs(sources, now);
    if (!cutoffs.length) return [];
    const db = this.open();
    if (!db) return [];
    this.prune(db);
    return pendingDays(db, cutoffs, mode, before, now, limit);
  }

  canWritePage(day: string, mode: JournalMode, manual = false): boolean {
    const db = this.open();
    if (!db) return false;
    this.prune(db);
    return available(db, day, mode, manual);
  }

  private withEvidence<T>(rows: MemoryRecord[], mode: 'add' | 'read', run: (db: DatabaseSync) => T): T | undefined {
    const db = this.db;
    if (!db || !rows.length) return;
    return this.change(db, mode, () => {
      const now = this.now();
      const epoch = db.prepare('SELECT epoch FROM state').get()?.epoch;
      const current = db.prepare('SELECT * FROM memories WHERE id = ?');
      for (const row of rows) {
        const stamp = this.snapshots.get(row);
        if (!stamp || stamp.epoch !== epoch || stamp.id !== row.id || row.muted || row.expires <= now ||
            !validOrigin(row, now, this.days(row.source))) return;
        const [live] = records(current.all(row.id));
        if (!live || (Object.keys(live) as (keyof MemoryRecord)[]).some(key => live[key] !== row[key])) return;
      }
      return run(db);
    });
  }

  savePage(value: NewPage, rows: MemoryRecord[], manual = false): boolean {
    return this.withEvidence(rows, 'add', db => writePage(db, value, rows, manual)) === true;
  }

  reread(day: string, rows: MemoryRecord[]): string | undefined {
    return this.withEvidence(rows, 'read', db => readDiary(db, day, rows));
  }

  // A policy transition invalidates in-flight permits, even if immediately
  // reversed. Shorter retention applies to existing rows and is never extended.
  invalidate() {
    this.tickets = new WeakSet();
    this.snapshots = new WeakMap();
    if (this.db) {
      try { this.refresh(this.db); } catch (error) {
        this.close();
        this.failed = true;
        if (error instanceof RemovalFailure) throw error;
      }
    }
  }

  // Explicit local management is still available after a source is disabled.
  // This projection must never be used as the pool for a model request.
  manageList(limit = 200, offset = 0): MemoryRecord[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(offset) || offset < 0) return [];
    const db = this.open();
    if (this.stopped) throw Error('暂时无法读取本机记忆。');
    if (!db) return [];
    this.prune(db);
    return records(db.prepare('SELECT * FROM memories WHERE expires > ? ORDER BY at DESC, rowid DESC LIMIT ? OFFSET ?')
      .all(this.now(), Math.min(limit, 200), offset));
  }

  correct(id: string, summary: string) {
    if (typeof id !== 'string' || !uuid.test(id) || !safe(summary, 96)) return false;
    return this.edit(db => {
      const updated = db.prepare('UPDATE memories SET summary = ?, entity = NULL, corrected = 1 WHERE id = ?')
        .run(summary, id);
      if (!updated.changes) return false;
      removeBranch(db, 'relatedId', id);
      return true;
    });
  }

  mute(id: string, muted: boolean) {
    if (typeof id !== 'string' || !uuid.test(id) || typeof muted !== 'boolean') return false;
    // The plan, its result and derived feelings are one topic. Muting only
    // the result could make an autonomous remark ask about the plan again.
    return this.edit(db => !!db.prepare(`WITH RECURSIVE topic(id, relatedId) AS (
      SELECT id, relatedId FROM memories WHERE id = ?
      UNION SELECT m.id, m.relatedId FROM memories m JOIN topic t ON m.id = t.relatedId OR m.relatedId = t.id
    ) UPDATE memories SET muted = ? WHERE id IN (SELECT id FROM topic)`).run(id, muted ? 1 : 0).changes);
  }

  forget(id: string) {
    return typeof id === 'string' && uuid.test(id) && this.edit(db => removeBranch(db, 'id', id));
  }

  forgetThread(threadId: string) {
    if (typeof threadId !== 'string' || !uuid.test(threadId)) return false;
    return this.edit(db => {
      removeBranch(db, 'threadId', threadId);
      return true;
    }, true);
  }

  forgetSchedule(ref: string) {
    if (typeof ref !== 'string' || !uuid.test(ref)) return false;
    const db = this.open();
    if (!db) return !this.stopped;
    this.prune(db);
    // An unrecorded calendar entry must leave no ID in the memory archive.
    const row = db.prepare("SELECT id FROM memories WHERE source = 'schedule' AND ref = ? AND expires > ?")
      .get(ref, this.now());
    return typeof row?.id !== 'string' || this.forget(row.id);
  }

  clear() {
    if (!this.open() && !this.stopped) {
      // A backup can outlive a missing database. Honour an explicit clear
      // without creating an empty store just to perform the purge.
      this.beforeArchiveRemoval?.();
      this.onArchiveChange?.(true);
      return true;
    }
    return this.edit(db => {
      db.exec(`INSERT OR IGNORE INTO forgotten SELECT ref FROM memories;
        INSERT OR IGNORE INTO forgotten SELECT ref FROM retention_caps;
        DELETE FROM memories; DELETE FROM journal; DELETE FROM deleted_pages; DELETE FROM front_page; DELETE FROM retention_caps`);
      db.prepare('UPDATE state SET clearedAt = ?').run(this.now());
      return true;
    }, true);
  }

  private edit(change: (db: DatabaseSync) => boolean, successIfAbsent = false) {
    this.tickets = new WeakSet();
    const db = this.open();
    if (!db) return !this.stopped && successIfAbsent;
    const changed = this.change(db, 'remove', () => {
      if (!change(db)) return false;
      db.exec('UPDATE state SET epoch = epoch + 1'); // Invalidate writers on other handles.
      return true;
    });
    this.schedule(db);
    return changed;
  }

  close() {
    this.failed = false;
    this.damagedPreview = undefined;
    this.stopped = true;
    clearTimeout(this.expiry);
    this.tickets = new WeakSet();
    this.db?.close();
    this.db = undefined;
  }
}
