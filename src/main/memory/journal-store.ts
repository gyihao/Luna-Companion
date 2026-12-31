// SPDX-License-Identifier: MPL-2.0
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { FrontPage, JournalAction, JournalEntry, JournalMilestone, JournalMode, JournalView } from '../../shared/journal';
import type { MemorySource } from '../../shared/memory-policy';
import type { MemoryRecord } from './index';

export type LocalEdit = { type: 'front'; value: FrontPage } |
  Extract<JournalAction, { type: 'favorite' | 'note' | 'delete' }>;
export type NewPage = Pick<JournalEntry, 'day' | 'mode' | 'title' | 'body' | 'lunaFavorite'>;

function valid(day: string, mode: JournalMode) {
  return (mode === 'diary' || mode === 'essay') && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

// Local reading only. Do not expose original IDs, credentials, excerpts,
// background job state or which page the reader has visited.
export function readJournal(db: DatabaseSync, offset: number): JournalView {
  const front = db.prepare('SELECT content FROM front_page WHERE id = 1').get()?.content;
  const rows = db.prepare(`WITH selected AS (
    SELECT *, rowid AS position FROM journal ORDER BY day DESC, rowid DESC LIMIT 100 OFFSET ?
  ) SELECT j.id, j.day, j.mode, j.title, j.body, j.note, j.favorite, j.lunaFavorite,
    max(m.imported) AS imported, group_concat(DISTINCT m.source) AS sources
    FROM selected j JOIN journal_sources s ON j.id = s.pageId JOIN memories m ON s.memoryId = m.id
    GROUP BY j.id ORDER BY j.day DESC, j.position DESC`).all(offset);
  return {
    ...(typeof front === 'string' && { front: JSON.parse(front) }),
    entries: rows.map(({ sources, favorite, lunaFavorite, imported, ...entry }) => ({
      ...entry, sources: String(sources).split(','), favorite: favorite === 1,
      lunaFavorite: lunaFavorite === 1, imported: imported === 1,
    } as JournalEntry)),
  };
}

// The controller validates field lengths and text. Keep user-provided metadata
// separate from primary evidence and never promote marginalia into memories.
export function editJournal(db: DatabaseSync, action: LocalEdit) {
  if (action.type === 'front') {
    const { name, met, dates, past, dedication } = action.value;
    const content = JSON.stringify({ name, met, dates: dates.map(({ day, label }) => ({ day, label })), past, dedication });
    db.prepare('INSERT OR REPLACE INTO front_page (id, content) VALUES (1, ?)').run(content);
    return true;
  }
  if (typeof action.id !== 'string') return false;
  switch (action.type) {
    case 'favorite':
      return typeof action.value === 'boolean' && !!db.prepare('UPDATE journal SET favorite = ? WHERE id = ?')
        .run(action.value ? 1 : 0, action.id).changes;
    case 'note':
      return typeof action.value === 'string' && !!db.prepare('UPDATE journal SET note = ? WHERE id = ?')
        .run(action.value, action.id).changes;
    case 'delete':
      db.prepare('INSERT OR REPLACE INTO deleted_pages SELECT day, mode, 1 FROM journal WHERE id = ?').run(action.id);
      return !!db.prepare('DELETE FROM journal WHERE id = ?').run(action.id).changes;
    default: return false;
  }
}

export function pendingDays(db: DatabaseSync, cutoffs: [MemorySource, number][], mode: JournalMode,
                            before: string, now: number, limit: number): string[] {
  if (!valid(before, mode) || !cutoffs.length || !Number.isSafeInteger(limit) || limit < 1) return [];
  const sources = cutoffs.map(() => '(m.source = ? AND m.at > ?)').join(' OR ');
  return db.prepare(`SELECT DISTINCT m.day FROM memories m
    WHERE (${sources}) AND m.day <= ? AND m.muted = 0 AND m.at <= ? AND m.expires > ?
      AND NOT EXISTS (SELECT 1 FROM journal j WHERE j.day = m.day AND j.mode = ?)
      AND NOT EXISTS (SELECT 1 FROM deleted_pages d WHERE d.day = m.day AND d.mode = ?)
    ORDER BY m.day DESC LIMIT ?`).all(...cutoffs.flat(), before, now, now, mode, mode, Math.min(limit, 100))
    .map(row => String(row.day));
}

export function available(db: DatabaseSync, day: string, mode: JournalMode, manual: boolean) {
  if (!valid(day, mode) || db.prepare('SELECT 1 FROM journal WHERE day = ? AND mode = ?').get(day, mode)) return false;
  const deleted = db.prepare('SELECT explicit FROM deleted_pages WHERE day = ? AND mode = ?').get(day, mode);
  return manual === true || !deleted;
}

export function recentPages(db: DatabaseSync, beforeDay: string, limit = 2): Array<{ day: string; mode: JournalMode; title: string; excerpt: string }> {
  if (!Number.isSafeInteger(limit) || limit < 1) return [];
  const rows = db.prepare(`SELECT day, mode, title, body FROM journal
    WHERE day <= ? ORDER BY day DESC, rowid DESC LIMIT ?`).all(beforeDay, Math.min(limit, 10));
  return rows.map(row => ({
    day: String(row.day),
    mode: row.mode as JournalMode,
    title: String(row.title ?? ''),
    excerpt: String(row.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
  }));
}

export function recentUserNotes(db: DatabaseSync, beforeDay: string, limit = 3): Array<{ day: string; note: string }> {
  if (!Number.isSafeInteger(limit) || limit < 1) return [];
  const sinceMs = Date.parse(beforeDay) - 14 * 86_400_000;
  const sinceDay = Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString().slice(0, 10) : '1970-01-01';
  const rows = db.prepare(`SELECT day, note FROM journal
    WHERE day <= ? AND day >= ? AND trim(note) <> '' ORDER BY day DESC, rowid DESC LIMIT ?`)
    .all(beforeDay, sinceDay, Math.min(limit, 10));
  return rows.map(row => ({ day: String(row.day), note: String(row.note).trim() }));
}

export function lastEntryDay(db: DatabaseSync, mode: JournalMode): string | undefined {
  const row = db.prepare('SELECT max(day) AS day FROM journal WHERE mode = ?').get(mode);
  return typeof row?.day === 'string' ? row.day : undefined;
}

export function computeMilestones(db: DatabaseSync, front: FrontPage | undefined, now: number): JournalMilestone[] {
  const list: JournalMilestone[] = [];
  const days = db.prepare(`SELECT DISTINCT day FROM (
    SELECT day FROM memories WHERE expires > ?
    UNION SELECT day FROM journal
  ) ORDER BY day ASC`).all(now).map(row => String(row.day));
  for (const n of [1, 7, 30, 100]) {
    if (days.length >= n) {
      list.push({
        id: 'days-' + n,
        day: days[n - 1],
        title: n === 1 ? '初记相伴' : '相伴满 ' + n + ' 天',
        detail: n === 1 ? '留下了第一份共同记忆。' : '在共同的日历上记下了第 ' + n + ' 个有迹可循的日子。',
        kind: 'days',
      });
    }
  }
  if (front?.met) {
    list.push({
      id: 'met-origin',
      day: front.met,
      title: '相识之日',
      detail: '扉页上记下的初识日期。',
      kind: 'met',
    });
    const metMs = Date.parse(front.met);
    if (Number.isFinite(metMs) && now >= metMs) {
      const years = Math.floor((now - metMs) / (365 * 86_400_000));
      if (years >= 1) {
        const annivDay = String(Number(front.met.slice(0, 4)) + years) + front.met.slice(4);
        list.push({
          id: 'met-year-' + years,
          day: annivDay,
          title: '相识 ' + years + ' 周年',
          detail: '转眼已经一同走过 ' + years + ' 个春秋。',
          kind: 'met',
        });
      }
    }
  }
  const focusRow = db.prepare(`SELECT count(*) AS cnt, max(day) AS day FROM memories
    WHERE expires > ? AND source = 'activity' AND instr(summary, '专注') > 0`).get(now);
  const focusCount = Number(focusRow?.cnt ?? 0);
  if (focusCount >= 1 && typeof focusRow?.day === 'string') {
    list.push({
      id: 'focus-count',
      day: focusRow.day,
      title: '一同专注 ' + focusCount + ' 次',
      detail: '安静并肩度过了 ' + focusCount + ' 段专注时光。',
      kind: 'focus',
    });
  }
  const workRow = db.prepare(`SELECT count(*) AS cnt, max(day) AS day FROM memories
    WHERE expires > ? AND source IN ('work', 'agyWork', 'workBrief', 'agyBrief')`).get(now);
  const workCount = Number(workRow?.cnt ?? 0);
  if (workCount >= 1 && typeof workRow?.day === 'string') {
    list.push({
      id: 'work-count',
      day: workRow.day,
      title: '协力工作 ' + workCount + ' 轮',
      detail: '在案头陪你完成过 ' + workCount + ' 轮工作记录。',
      kind: 'work',
    });
  }
  return list.sort((a, b) => b.day.localeCompare(a.day));
}

function coversDay(day: string, rows: MemoryRecord[]) {
  // Only the original plan may be cited from another date, alongside its
  // actual result. Both are linked so retracting either removes this page.
  return rows.length > 0 && new Set(rows.map(row => row.id)).size === rows.length &&
    rows.every(row => row.day === day || (row.kind === 'plan' && row.day < day &&
      rows.some(result => result.day === day && result.kind === 'result' && result.relatedId === row.id &&
        result.source === row.source && row.at <= result.at)));
}

// Re-read only a diary whose entire evidence set remains eligible for the
// current task. Never fetch notes, other prose, the front page or favorites.
export function readDiary(db: DatabaseSync, day: string, rows: MemoryRecord[]) {
  if (!valid(day, 'diary') || !coversDay(day, rows)) return;
  const list = rows.map(() => '?').join(',');
  const body = db.prepare(`SELECT body FROM journal j WHERE j.day = ? AND j.mode = 'diary'
    AND EXISTS (SELECT 1 FROM journal_sources WHERE pageId = j.id)
    AND NOT EXISTS (SELECT 1 FROM journal_sources WHERE pageId = j.id AND memoryId NOT IN (${list}))`)
    .get(day, ...rows.map(row => row.id))?.body;
  return typeof body === 'string' ? body : undefined;
}

export function writePage(db: DatabaseSync, page: NewPage, rows: MemoryRecord[], manual: boolean) {
  const { day, mode, title, body, lunaFavorite } = page;
  if (!available(db, day, mode, manual) || typeof title !== 'string' || typeof body !== 'string' || !body.trim() ||
      typeof lunaFavorite !== 'boolean' || !coversDay(day, rows)) return false;
  const id = randomUUID();
  db.prepare('DELETE FROM deleted_pages WHERE day = ? AND mode = ?').run(day, mode);
  db.prepare('INSERT INTO journal (id, day, mode, title, body, lunaFavorite) VALUES (?,?,?,?,?,?)')
    .run(id, day, mode, title, body, lunaFavorite ? 1 : 0);
  const link = db.prepare('INSERT INTO journal_sources (pageId, memoryId) VALUES (?, ?)');
  for (const row of rows) link.run(id, row.id);
  return true;
}
