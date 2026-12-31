// SPDX-License-Identifier: MPL-2.0
import { randomUUID } from 'node:crypto';
import {
  dayTime, localDay, scheduleLimit, snoozeMinutes, titleLimit,
  type ScheduleCommand, type ScheduleDraft, type ScheduleRow,
} from '../shared/schedule';

// Retain only the latest occurrence of a repeating rule. Its local date is
// also a high-water mark across clock rollback, reload and repeated DST hours.
type Occurrence = { day: string; status: 'due' | 'done' | 'skipped'; snooze?: number };
export type ScheduleItem = ScheduleDraft & { id: string; memoryRevision?: number; last?: Occurrence };

function readDraft(value: unknown, stored = false): ScheduleDraft | undefined {
  if (!value || typeof value !== 'object') return;
  const { title, date, time, repeat } = value as ScheduleDraft;
  if (typeof title !== 'string' || !title.trim() || title.length > titleLimit || /[\u0000-\u001f\u007f]/.test(title) ||
      typeof date !== 'string' || typeof time !== 'string' || !Number.isFinite(dayTime(date, time, stored ? 'stored' : 'strict')) ||
      !['once', 'daily', 'weekdays', 'weekends', 'weekly', 'monthly'].includes(repeat)) return;
  return { title: title.trim(), date, time, repeat };
}

export function readItems(value: unknown): ScheduleItem[] | undefined {
  const data = value as { version: number; items: ScheduleItem[] };
  if (data?.version !== 1 || !Array.isArray(data.items) || data.items.length > scheduleLimit) return;
  const seen = new Set<string>(), result: ScheduleItem[] = [];
  for (const entry of data.items) {
    const draft = readDraft(entry, true);
    if (!draft || typeof entry.id !== 'string' || !/^[\w-]{1,64}$/.test(entry.id) || seen.has(entry.id)) return;
    seen.add(entry.id);
    const item: ScheduleItem = { ...draft, id: entry.id };
    if (entry.memoryRevision !== undefined) {
      if (!Number.isSafeInteger(entry.memoryRevision) || entry.memoryRevision < 1) return;
      item.memoryRevision = entry.memoryRevision;
    }
    if (entry.last !== undefined) {
      const last = entry.last;
      if (!last || typeof last.day !== 'string' || last.day < item.date ||
          !Number.isFinite(dayTime(last.day, item.time, 'stored')) || !['due', 'done', 'skipped'].includes(last.status) ||
          (item.repeat === 'once' && last.day !== item.date) ||
          (last.snooze !== undefined && (last.status !== 'due' || !Number.isSafeInteger(last.snooze) ||
            last.snooze <= 0 || last.snooze > 8640000000000000))) return;
      item.last = { day: last.day, status: last.status, snooze: last.snooze };
    }
    result.push(item);
  }
  return result;
}

// Move by calendar day, never by 24 elapsed hours.
function shift(day: string, delta: number) {
  const d = new Date(day + 'T12:00:00');
  return localDay(d.setDate(d.getDate() + delta));
}
function eligible(item: ScheduleDraft, day: string) {
  const at = dayTime(day, item.time, 'stored');
  if (!Number.isFinite(at)) return NaN;
  const weekday = new Date(at).getDay();
  if (item.repeat === 'weekdays') return weekday === 0 || weekday === 6 ? NaN : at;
  if (item.repeat === 'weekends') return weekday === 0 || weekday === 6 ? at : NaN;
  if (item.repeat === 'weekly') {
    const baseWeekday = new Date(item.date + 'T12:00:00').getDay();
    return weekday === baseWeekday ? at : NaN;
  }
  if (item.repeat === 'monthly') {
    const targetDom = Number(item.date.slice(8, 10));
    const year = Number(day.slice(0, 4));
    const month = Number(day.slice(5, 7));
    const dom = Number(day.slice(8, 10));
    const lastDay = new Date(year, month, 0).getDate();
    return dom === Math.min(targetDom, lastDay) ? at : NaN;
  }
  return at;
}

function latest(item: ScheduleItem, now: number): number | null {
  if (item.repeat === 'once') {
    const at = dayTime(item.date, item.time, 'stored');
    return !item.last && at <= now ? at : null;
  }
  let day = localDay(now);
  const lookback = item.repeat === 'monthly' ? 31 : 7;
  // Include today AND the full previous cycle. Before this Friday's alarm,
  // the most recent weekly occurrence may be exactly seven days ago.
  for (let i = 0; i <= lookback && day >= item.date && (!item.last || day > item.last.day); i++) {
    const at = eligible(item, day);
    if (at <= now) return at;
    day = shift(day, -1);
  }
  return null;
}

export function nextTime(item: ScheduleItem): number | null {
  if (item.repeat === 'once' && item.last) return item.last.snooze ?? null;
  let day = item.last ? shift(item.last.day, 1) : item.date;
  const limit = item.repeat === 'monthly' ? 32 : 7;
  for (let i = 0; i < limit; i++) {
    const at = eligible(item, day);
    if (Number.isFinite(at)) return Math.min(at, item.last?.snooze ?? Infinity);
    day = shift(day, 1);
  }
  return item.last?.snooze ?? null;
}

export function settle(items: ScheduleItem[], now: number) {
  let dueAt = -Infinity;
  const next = items.map(item => {
    const at = latest(item, now);
    if (at !== null) {
      dueAt = Math.max(dueAt, at);
      return { ...item, last: { day: localDay(at), status: 'due' as const } };
    }
    if (item.last?.snooze && item.last.snooze <= now) {
      dueAt = Math.max(dueAt, item.last.snooze);
      return { ...item, last: { day: item.last.day, status: 'due' as const } };
    }
    return item;
  });
  return { next, dueAt };
}

export function row(item: ScheduleItem, today: string): ScheduleRow {
  const { last, memoryRevision: _local, ...rule } = item;
  const next = nextTime(item);
  const status = last?.status === 'due' ? (last.snooze ? 'snoozed' : 'due') : next === null ? 'done' : 'upcoming';
  const at = status === 'due' || next === null ? dayTime(last?.day ?? item.date, item.time, 'stored') : next;
  return { ...rule, status, at, next, completedToday: last?.day === today && last.status === 'done' };
}

// All edits create a candidate list. The caller commits it only after the
// atomic file replacement succeeds. No renderer-supplied progress is trusted.
export function editItems(items: ScheduleItem[], command: ScheduleCommand, now: number): ScheduleItem[] | string {
  if (!command || typeof command !== 'object') return '无效的日程操作。';
  const old = command.action === 'add' ? undefined : items.find(item => item.id === command.id);
  if (command.action !== 'add' && !old) return '这条日程已经变动，请重新查看。';
  if (command.action === 'add' || command.action === 'edit') {
    if (!old && items.length >= scheduleLimit) return '日程已满，请先删除不再需要的事项。';
    const unchangedTime = !!old && old.date === command.draft?.date && old.time === command.draft?.time;
    const draft = readDraft(command.draft, unchangedTime);
    if (!draft) return '请检查事项、日期、时间与重复方式。';
    const item: ScheduleItem = { ...draft, id: old?.id ?? randomUUID() };
    if (old) {
      if (old.memoryRevision === Number.MAX_SAFE_INTEGER) return '请重新添加这项日程。';
      item.memoryRevision = (old.memoryRevision ?? 0) + 1;
    }
    if (old && old.date === item.date && old.time === item.time && old.repeat === item.repeat) {
      item.last = old.last;
    } else {
      const past = latest(item, now);
      if (past !== null) {
        if (item.repeat === 'once') return '一次性事项请选择将来的时间。';
        item.last = { day: localDay(past), status: 'skipped' };
      }
      if (nextTime(item) === null) return '请选择有效的下次提醒日期。';
    }
    return old ? items.map(entry => entry === old ? item : entry) : [...items, item];
  }
  if (old) {
    if (command.action === 'delete') return items.filter(item => item !== old);
    const pending = old.last?.status === 'due' ? old.last : undefined;
    let last: Occurrence;
    if (command.action === 'snooze' && pending && !pending.snooze) {
      const snooze = now + snoozeMinutes * 60_000;
      if (snooze >= (nextTime(old) ?? Infinity)) return '下一次日程即将到点，请直接等待下一次提醒。';
      last = { ...pending, snooze };
    } else if (command.action === 'done') {
      const next = nextTime(old);
      if (!pending && (next === null || (old.repeat !== 'once' && localDay(next) !== localDay(now))))
        return '只能完成本次或今天的重复事项。';
      last = { day: pending?.day ?? localDay(next!), status: 'done' };
    } else return '这项操作当前不可用。';
    return items.map(entry => entry === old ? { ...old, last } : entry);
  }
  return '无效的日程操作。';
}
