// SPDX-License-Identifier: MPL-2.0
import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { localDay, type ScheduleCommand, type ScheduleCue, type ScheduleResult } from '../shared/schedule';
import { editItems, nextTime, readItems, row, settle, type ScheduleItem } from './schedule-rules';
import type { LunaStore } from './store';
import type { LunaWatcher } from './watchers/bus';

type Store = Pick<LunaStore, 'getSettings' | 'readSchedule' | 'saveSchedule'>;
type Power = Pick<Electron.PowerMonitor, 'on' | 'off'>;
const unavailable = '无法读取本机日程，原文件已保留。';
const saveFailed = '日程未能写入本机，请检查存储空间后重试。';

export class ScheduleWatcher implements LunaWatcher {
  readonly id = 'schedule';
  private running = false;
  private enabled = false;
  private items?: ScheduleItem[];
  private revision = 0;
  private nextAt = Infinity;
  private lastDue = -Infinity;
  private day = '';
  private offset = 0;
  private dirty = false;
  private timer?: NodeJS.Timeout;
  private listening = false;
  private suspended = false;
  private opening = false;

  // Only the visible status card may request private rows. Send the same
  // generic revision notification as an edit to wake an already open card.
  requestOpen() {
    if (!this.enabled) return;
    this.opening = true;
    this.publish(this.revision);
  }

  cancelOpen() { this.opening = false; }

  // A crash between a schedule edit and removal of the old memory must
  // never bring a deleted or superseded plan back into a model request.
  hasPlan(matches: (item: ScheduleItem) => boolean) {
    return this.enabled && !this.suspended && !!this.items?.some(item =>
      !(item.repeat === 'once' && item.last?.status === 'done') && matches(item));
  }

  constructor(private readonly store: Store, private readonly power: Power,
    private readonly publish: (revision: number, cue?: ScheduleCue) => void,
    private readonly edited?: (before?: ScheduleItem, after?: ScheduleItem) => void) {}

  start() {
    this.running = true;
    this.reconfigure();
  }

  stop() {
    this.running = false;
    this.reconfigure();
  }

  reconfigure() {
    const enabled = this.running && this.store.getSettings().watchers.scheduleEnabled === true;
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.revision++;
    if (enabled) this.load();
    else {
      this.cancelOpen();
      this.disarm();
      this.items = undefined;
      this.dirty = false;
      this.nextAt = Infinity;
      this.lastDue = -Infinity;
    }
  }

  // Reserve the short performance window on both sides of the deadline.
  // Works regardless of whether the focus or the schedule timeout fires first.
  near(now = Date.now()) {
    return this.enabled && (Math.abs(this.nextAt - now) <= 7000 || Math.abs(this.lastDue - now) <= 7000);
  }

  private load() {
    try { this.items = readItems(this.store.readSchedule()); }
    catch { this.items = undefined; }
    if (this.items) this.check(false, true);
  }

  private save(items: ScheduleItem[]) {
    try {
      this.store.saveSchedule(items);
      this.dirty = false;
      return true;
    } catch { return false; }
  }

  hasPending(): boolean {
    return this.enabled && !!this.items?.some(item => row(item, localDay(Date.now())).status === 'due');
  }

  read(details: boolean): ScheduleResult {
    if (!this.enabled) return { error: '轻量日程已关闭。' };
    if (!this.items) this.load();
    if (!this.items) return { error: unavailable };
    if (this.dirty && !this.save(this.items)) return { error: saveFailed };
    const today = localDay(Date.now());
    const rows = this.items.map(item => row(item, today));
    if (details) this.cancelOpen();
    return { view: {
      revision: this.revision, today,
      ...(this.opening ? { openAgenda: true } : {}),
      count: rows.filter(entry => localDay(entry.at) === today || entry.completedToday ||
        (entry.next !== null && localDay(entry.next) === today)).length,
      pending: rows.filter(entry => entry.status === 'due').length,
      next: Number.isFinite(this.nextAt) ? this.nextAt : null,
      ...(details ? { rows } : {}),
    } };
  }

  change(command: ScheduleCommand, revision: number): ScheduleResult {
    if (!this.enabled || !this.items || this.suspended) return { error: '日程暂不可用。' };
    const now = Date.now();
    if (this.items.length && (now >= this.nextAt || this.day !== localDay(now) ||
        this.offset !== new Date(now).getTimezoneOffset())) this.check(false);
    if (revision !== this.revision) return { error: '日程刚有变化，请核对后重试。' };
    const next = editItems(this.items, command, now);
    if (typeof next === 'string') return { error: next };
    if (!this.save(next)) return { error: saveFailed };
    // Only an explicit saved edit can contribute a plan. Reading old rows,
    // reminders, snoozing and settling a missed alarm never create evidence.
    const before = command.action === 'add' ? undefined : this.items.find(item => item.id === command.id);
    this.items = next;
    if (command.action === 'add') this.edited?.(undefined, next.at(-1));
    if (command.action === 'edit') this.edited?.(before, next.find(item => item.id === command.id));
    if (command.action === 'delete' || (command.action === 'done' && before?.repeat === 'once'))
      this.edited?.(before);
    this.arm(Date.now());
    this.publish(++this.revision);
    return this.read(true);
  }

  private suspend = () => {
    this.suspended = true;
    clearTimeout(this.timer);
  };
  private resume = () => {
    this.suspended = false;
    this.check(false);
  };
  private disarm() {
    clearTimeout(this.timer);
    if (!this.listening) return;
    this.power.off('suspend', this.suspend);
    this.power.off('resume', this.resume);
    this.listening = this.suspended = false;
  }

  private check(live: boolean, initial = false) {
    if (!this.items || this.suspended) return;
    const now = Date.now();
    const dayChanged = this.day !== localDay(now) || this.offset !== new Date(now).getTimezoneOffset();
    if (!initial && !dayChanged && now < this.nextAt) return this.wait(now);
    const { next, dueAt } = settle(this.items, now);
    const due = Number.isFinite(dueAt);
    if (due) {
      this.items = next;
      this.dirty = !this.save(next);
      this.lastDue = dueAt;
    }
    const oldNext = this.nextAt;
    this.arm(now);
    if (!initial && (due || dayChanged || oldNext !== this.nextAt)) {
      const revision = ++this.revision;
      // All simultaneous entries share one generic opportunity. Missed items
      // stay available in the agenda, never as a replay queue.
      const cue = live && due && now - dueAt <= 2000 ? { revision, issuedAt: dueAt } : undefined;
      this.publish(revision, cue);
    }
  }

  private arm(now: number) {
    this.day = localDay(now);
    this.offset = new Date(now).getTimezoneOffset();
    this.nextAt = Math.min(...(this.items ?? []).map(entry => nextTime(entry) ?? Infinity));
    if (!this.items?.length) return this.disarm();
    if (!this.listening) {
      this.power.on('suspend', this.suspend);
      this.power.on('resume', this.resume);
      this.listening = true;
    }
    this.wait(now);
  }

  private wait(now: number) {
    clearTimeout(this.timer);
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    // One timeout for the whole list. Check wall-clock changes without a
    // per-frame renderer loop, daily writes or a timer for each item.
    // Saving or a clock change can cross the deadline while arming. Allow a
    // short recheck even then, but never spin on an already elapsed time.
    const delay = Number.isFinite(this.nextAt)
      ? Math.min(this.nextAt > now ? this.nextAt - now : 1000, midnight - now, 60_000)
      : midnight - now;
    this.timer = setTimeout(() => this.check(true), delay > 0 ? delay : 1000);
  }
}

export function registerSchedule(ipc: Pick<IpcMain, 'handle'>, schedule: ScheduleWatcher,
  allowed: (event: IpcMainInvokeEvent) => boolean) {
  const requireStatus = (event: IpcMainInvokeEvent) => {
    if (!allowed(event)) throw new Error('拒绝未授权的日程请求');
  };
  ipc.handle('luna:get-schedule', (event, details) => {
    requireStatus(event);
    return schedule.read(details === true);
  });
  ipc.handle('luna:change-schedule', (event, command, revision) => {
    requireStatus(event);
    return schedule.change(command, revision);
  });
}
