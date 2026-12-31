// SPDX-License-Identifier: MPL-2.0
import { randomUUID } from 'node:crypto';
import { constants, copyFileSync, existsSync, lstatSync, renameSync, rmSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import type { FrontPage, JournalMode } from '../../shared/journal';
import { memorySources, type MemorySource } from '../../shared/memory-policy';
import { databaseVersion, openDatabase, transaction } from './database';
import type { MemoryRecord } from './index';
import { habitPreference } from './companion';
import { localJournalText } from './journal-writing';

const dayMs = 86400000;
type Row = Omit<MemoryRecord, 'threadId'> & { threadId: string | null };
type Slot = { day: string; mode: JournalMode };
type Page = Slot & { id: string; title: string; body: string; note: string; favorite: boolean;
  lunaFavorite: boolean; links: string[] };
type Deleted = Slot & { explicit: boolean };
type Data = { version: 1; createdAt: number; memories: Row[]; pages: Page[];
  front: FrontPage | null; forgotten: string[]; deleted: Deleted[] };
type Local = { data: Data; caps: Map<string, number>; clearedAt: number };
type Policy = (source: MemorySource) => number;
export type ArchiveSummary = { memories: number; pages: number; front: boolean; skipped: number;
  skippedSources: MemorySource[]; kept: number; damaged?: true };
const key = (p: Slot) => p.day + '/' + p.mode;
const id = (v: string) => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const instant = (t: number) => Number.isSafeInteger(t) && t >= 0 && t <= 253402300799999;
const date = (d: string) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const slot = (p: Slot) => date(p.day) && (p.mode === 'diary' || p.mode === 'essay');
const list = (a: unknown[], max: number) => Array.isArray(a) && a.length <= max &&
  Object.keys(a).length === a.length;

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('档案版本、格式或来源关联无效。');
}

function fields(value: object, keys: string) {
  const allowed = keys.split(' ');
  check(value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).length === allowed.length &&
    allowed.every(name => 'value' in (Object.getOwnPropertyDescriptor(value, name) ?? {})));
}

// File bytes and SQL never cross this boundary. Validate the entire graph,
// including records which are about to be skipped by the current policy.
export function validateArchive(input: unknown, approve: (row: Row) => boolean): Data {
  const data = input as Data;
  fields(data, 'version createdAt memories pages front forgotten deleted');
  check(data.version === 1 && instant(data.createdAt) && list(data.memories, 100000) &&
    list(data.pages, 50000) && list(data.forgotten, 500000) && list(data.deleted, 100000));
  const refs = new Set(data.forgotten);
  check(refs.size === data.forgotten.length && data.forgotten.every(id));
  // Parents precede derivatives in the portable format. This excludes cycles
  // without recursively traversing a potentially untrusted graph.
  const ids = new Map<string, Row>();
  const depth = new Map<string, number>();
  for (const row of data.memories) {
    fields(row, 'id source ref evidence at offsetMinutes day expires kind summary entity relatedId threadId muted corrected imported');
    check(id(row.id) && id(row.ref) && !ids.has(row.id) && !refs.has(row.ref) &&
      memorySources.includes(row.source) && instant(row.at) && instant(row.expires) &&
      row.at <= data.createdAt && row.expires > data.createdAt &&
      row.expires <= row.at + 36500 * dayMs && (row.expires - row.at) % dayMs === 0 &&
      (row.threadId === null || (row.source === 'chat' && id(row.threadId))) &&
      (row.entity === null || typeof row.entity === 'string') &&
      (row.relatedId === null || id(row.relatedId)) &&
      typeof row.muted === 'boolean' && typeof row.corrected === 'boolean' && typeof row.imported === 'boolean' &&
      (!row.corrected || row.entity === null) &&
      (!row.imported || (row.source === 'chat' && !row.relatedId && ['statement', 'plan', 'wish'].includes(row.kind))) &&
      approve(row) && date(row.day) && new Date(row.at + row.offsetMinutes * 60000).toISOString().slice(0, 10) === row.day);
    if (row.relatedId) {
      const parent = ids.get(row.relatedId);
      const level = (depth.get(row.relatedId) ?? 0) + 1;
      check(parent && parent.source === row.source && parent.at <= row.at && level <= 64 &&
        parent.muted === row.muted && (row.kind !== 'result' || parent.kind === 'plan'));
      depth.set(row.id, level);
    }
    ids.set(row.id, row);
    refs.add(row.ref);
  }
  const slots = new Set<string>(), pageIds = new Set<string>();
  for (const p of data.pages) {
    fields(p, 'id day mode title body note favorite lunaFavorite links');
    check(id(p.id) && !pageIds.has(p.id) && slot(p) && !slots.has(key(p)) &&
      localJournalText(p.title, 256, p.mode === 'diary') && localJournalText(p.body, 4800) && localJournalText(p.note, 200, true) &&
      typeof p.favorite === 'boolean' && typeof p.lunaFavorite === 'boolean' &&
      list(p.links, 64) && p.links.length && p.links.length === new Set(p.links).size);
    const linked = p.links.map(link => ids.get(link));
    check(linked.every(row => row && (row.day === p.day || (row.kind === 'plan' && row.day < p.day &&
      linked.some(r => r?.day === p.day && r.kind === 'result' && r.relatedId === row.id)))));
    slots.add(key(p));
    pageIds.add(p.id);
  }
  for (const removed of data.deleted) {
    fields(removed, 'day mode explicit');
    check(slot(removed) && typeof removed.explicit === 'boolean' && !slots.has(key(removed)));
    slots.add(key(removed));
  }
  if (data.front !== null) {
    const f = data.front;
    fields(f, 'name met dates past dedication');
    check(localJournalText(f.name, 16) && !f.name.includes('\n') && (f.met === '' || date(f.met)) &&
      localJournalText(f.past, 400, true) && localJournalText(f.dedication, 256) && list(f.dates, 12));
    for (const d of f.dates) {
      fields(d, 'day label');
      check(date(d.day) && localJournalText(d.label, 24) && !d.label.includes('\n'));
    }
  }
  return data;
}

export function empty(now: number): Local {
  return { data: { version: 1, createdAt: now, memories: [], pages: [], front: null, forgotten: [], deleted: [] },
    caps: new Map(), clearedAt: -1 };
}

function readRows(db: DatabaseSync, now: number) {
  const current = empty(now);
  const version = databaseVersion(db);
  if (version === 0) return current;
  const data = current.data;
  data.memories = db.prepare('SELECT * FROM memories ORDER BY rowid').all().map(m => ({
    ...m, threadId: m.threadId ?? null, imported: m.imported === 1, muted: m.muted === 1, corrected: m.corrected === 1,
  } as Row));
  data.forgotten = db.prepare('SELECT ref FROM forgotten').all().map(r => String(r.ref));
  if (version >= 3) {
    const front = db.prepare('SELECT content FROM front_page WHERE id=1').get()?.content;
    if (typeof front === 'string') data.front = JSON.parse(front);
    const links = new Map<string, string[]>();
    for (const link of db.prepare('SELECT pageId, memoryId FROM journal_sources').all()) {
      const pageId = String(link.pageId), group = links.get(pageId) ?? [];
      group.push(String(link.memoryId));
      links.set(pageId, group);
    }
    data.pages = db.prepare('SELECT * FROM journal ORDER BY rowid').all().map(p => ({
      ...p, favorite: p.favorite === 1, lunaFavorite: p.lunaFavorite === 1, links: links.get(String(p.id)) ?? [],
    } as Page));
    data.deleted = db.prepare('SELECT * FROM deleted_pages').all().map(p => ({ ...p, explicit: p.explicit === 1 } as Deleted));
  }
  if (version >= 4) {
    current.clearedAt = Number(db.prepare('SELECT clearedAt FROM state').get()?.clearedAt);
    for (const cap of db.prepare('SELECT * FROM retention_caps').all()) current.caps.set(String(cap.ref), Number(cap.expires));
  }
  return current;
}

// Preview including on an older installation is strictly read-only.
export function inspectArchive(file: string, live: DatabaseSync | undefined, now: number) {
  if (!live && !lstatSync(file, { throwIfNoEntry: false })) return empty(now);
  const db = live ?? openDatabase(file, true);
  try {
    db.exec('BEGIN');
    try {
      databaseVersion(db); // Check future schemas even on an already-open handle.
      if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get())
        throw new DamagedStore();
      return readRows(db, now);
    } finally { db.exec('ROLLBACK'); }
  } finally { if (!live) db.close(); }
}

class DamagedStore extends Error {}
export function damaged(error: unknown) {
  const code = (error as { errcode?: number })?.errcode;
  return error instanceof DamagedStore || code === 11 || code === 26;
}

// Previews use exactly the same selection as the write transaction. A page is
// indivisible: keeping private material means retaining all of its evidence.
export function plan(local: Local, incoming: Data, now: number, days: Policy) {
  const data = empty(now).data;
  const limits = new Map(memorySources.map(source => [source, days(source)]));
  const blocked = new Set<MemorySource>();
  const forgotten = new Set([...local.data.forgotten, ...incoming.forgotten]);
  const incomingRefs = new Set(incoming.memories.map(row => row.ref));
  const deleted = new Map<string, Deleted>();
  const cleared = local.clearedAt >= incoming.createdAt;
  for (const p of [...local.data.deleted, ...incoming.deleted]) {
    if (!deleted.get(key(p))?.explicit) deleted.set(key(p), p);
  }
  const active = new Map<string, Row>();
  const localByRef = new Map<string, Row>();
  const adjacent = new Map<string, string[]>();
  const keep = new Set<string>();
  const connect = (a: string, b: string) => {
    adjacent.get(a)!.push(b);
    adjacent.get(b)!.push(a);
  };
  for (const row of local.data.memories) {
    const allowed = limits.get(row.source);
    const expires = allowed ? Math.min(row.expires, row.at + allowed * dayMs) : row.expires;
    if (expires <= now || (row.relatedId && !active.has(row.relatedId))) {
      forgotten.add(row.ref);
      continue;
    }
    active.set(row.id, { ...row, expires });
    localByRef.set(row.ref, row);
    adjacent.set(row.id, []);
    if (row.relatedId) connect(row.id, row.relatedId);
    // A rollback must not reinstate an invitation withdrawn after the backup.
    const newerHabit = row.at >= incoming.createdAt && !incomingRefs.has(row.ref) && !forgotten.has(row.ref) &&
      (row.source === 'chat' || row.source === 'manual') && row.evidence === 'user' &&
      (row.kind === 'wish' || row.kind === 'statement') && habitPreference(row.summary);
    if (!allowed || row.at > now || row.corrected || row.muted || cleared || newerHabit) keep.add(row.id);
  }
  const pages = local.data.pages.filter(page => {
    if (!page.links.every(link => active.has(link))) {
      if (!deleted.has(key(page))) deleted.set(key(page), { day: page.day, mode: page.mode, explicit: false });
      return false;
    }
    for (const link of page.links.slice(1)) connect(page.links[0], link);
    return true;
  });
  // Set iteration includes newly added nodes, even on long dependency chains.
  for (const root of keep) for (const link of adjacent.get(root)!) keep.add(link);
  for (const row of active.values()) if (keep.has(row.id)) {
    forgotten.delete(row.ref);
    data.memories.push(row);
  }
  data.pages = pages.filter(p => keep.has(p.links[0]));
  const slots = new Set(data.pages.map(key)), pageIds = new Set(data.pages.map(p => p.id));
  for (const slot of slots) deleted.delete(slot);
  const accepted = new Set<string>(), expired = new Set<string>();
  let skipped = 0;
  for (const row of incoming.memories) {
    const localRow = localByRef.get(row.ref);
    check(!active.has(row.id) || active.get(row.id)?.ref === row.ref);
    check(!localRow || (localRow.source === row.source && localRow.at === row.at &&
      localRow.evidence === row.evidence && localRow.threadId === row.threadId));
    if (localRow?.id === row.id) check(localRow.kind === row.kind && localRow.imported === row.imported &&
      localRow.relatedId === row.relatedId && localRow.offsetMinutes === row.offsetMinutes &&
      (localRow.corrected || row.corrected || (localRow.summary === row.summary && localRow.entity === row.entity)));
    const allowed = limits.get(row.source);
    if (!allowed) blocked.add(row.source);
    if (forgotten.has(row.ref)) expired.add(row.id);
    if (cleared || !allowed || row.at > now || forgotten.has(row.ref) || (localRow && keep.has(localRow.id))) {
      skipped++;
      continue;
    }
    const expires = Math.min(row.expires, row.at + allowed * dayMs,
      local.caps.get(row.ref) ?? Infinity, localRow?.expires ?? Infinity);
    check(expires <= now || (expires - row.at) % dayMs === 0);
    if (expires <= now || (row.relatedId && !accepted.has(row.relatedId))) {
      if (expires <= now || (row.relatedId && expired.has(row.relatedId))) {
        expired.add(row.id);
        forgotten.add(row.ref);
      }
      skipped++;
      continue;
    }
    accepted.add(row.id);
    data.memories.push({ ...row, expires });
  }
  for (const p of incoming.pages) {
    if (slots.has(key(p)) || pageIds.has(p.id) || deleted.has(key(p)) || !p.links.every(link => accepted.has(link))) {
      skipped++;
      continue;
    }
    data.pages.push(p);
  }
  data.front = cleared ? local.data.front : incoming.front;
  if (cleared && incoming.front) skipped++;
  data.forgotten = [...forgotten];
  data.deleted = [...deleted.values()];
  const summary: ArchiveSummary = { memories: data.memories.length, pages: data.pages.length, front: !!data.front,
    skipped, skippedSources: [...blocked], kept: keep.size };
  return { data, summary };
}

function install(db: DatabaseSync, data: Data) {
  db.exec(`INSERT INTO retention_caps SELECT ref, expires FROM memories WHERE true ON CONFLICT(ref)
      DO UPDATE SET expires = min(excluded.expires, expires);
    DELETE FROM journal; DELETE FROM memories; DELETE FROM deleted_pages; DELETE FROM front_page;
    DELETE FROM forgotten; UPDATE state SET epoch = epoch + 1;`);
  const add = db.prepare(`INSERT INTO memories
    (id, source, ref, evidence, at, offsetMinutes, day, expires, kind, summary, entity, relatedId, threadId, muted, corrected, imported)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const r of data.memories) add.run(r.id, r.source, r.ref, r.evidence, r.at, r.offsetMinutes, r.day,
    r.expires, r.kind, r.summary, r.entity, r.relatedId, r.threadId, Number(r.muted), Number(r.corrected), Number(r.imported));
  const page = db.prepare('INSERT INTO journal(id, day, mode, title, body, favorite, lunaFavorite, note) VALUES (?,?,?,?,?,?,?,?)');
  const link = db.prepare('INSERT INTO journal_sources(pageId, memoryId) VALUES (?,?)');
  for (const p of data.pages) {
    page.run(p.id, p.day, p.mode, p.title, p.body, +p.favorite, +p.lunaFavorite, p.note);
    for (const ref of p.links) link.run(p.id, ref);
  }
  if (data.front) db.prepare('INSERT INTO front_page(id,content) VALUES(1,?)').run(JSON.stringify(data.front));
  const forget = db.prepare('INSERT INTO forgotten(ref) VALUES (?)');
  for (const ref of data.forgotten) forget.run(ref);
  const remove = db.prepare('INSERT INTO deleted_pages(day,mode,explicit) VALUES (?,?,?)');
  for (const p of data.deleted) remove.run(p.day, p.mode, +p.explicit);
}

export function replace(db: DatabaseSync, incoming: Data, now: number, days: Policy) {
  return transaction(db, () => {
    const { data, summary } = plan(readRows(db, now), incoming, now, days);
    install(db, data);
    return summary;
  });
}

// A damaged local file is never loaded as an imported database. Build a clean
// replacement alongside it and switch only after the full transaction succeeds.
export function fileStamp(file: string) {
  const stat = lstatSync(file, { bigint: true });
  check(stat.isFile() && !['-wal', '-shm', '-journal'].some(ext => existsSync(file + ext)));
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
}

export function recover(file: string, stamp: string, incoming: Data, now: number, days: Policy) {
  const tmp = file + '.new-' + randomUUID();
  const original = file + '.corrupt-' + randomUUID();
  try {
    const db = openDatabase(tmp);
    let summary;
    try { summary = replace(db, incoming, now, days); }
    finally { db.close(); }
    check(fileStamp(file) === stamp);
    copyFileSync(file, original, constants.COPYFILE_EXCL);
    check(fileStamp(file) === stamp);
    renameSync(tmp, file);
    return { ...summary, damaged: true as const };
  } finally { rmSync(tmp, { force: true }); }
}
