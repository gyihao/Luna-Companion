// SPDX-License-Identifier: MPL-2.0
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { writingPaused, backgroundPaused } from '../../shared/pauses';
import type { FrontPage, JournalAction, JournalEntry, JournalMilestone, JournalMode, JournalStatus, JournalView } from '../../shared/journal';
import { mayShareMemory } from '../../shared/memory-policy';
import { localDay } from '../../shared/schedule';
import { BudgetStop } from '../api-meter';
import type { ProviderManager } from '../providers';
import type { LunaStore } from '../store';
import type { SharedMemory } from './index';
import { HistoryImport, validDay } from './history-import';
import { diarySources, journalRequest, materials, pageFromAnswer, printable } from './journal-writing';

type Store = Pick<LunaStore, 'getSettings' | 'threadId' | 'generationVersion' | 'getHistory' | 'getLegacyHistory'>;
type Writer = Pick<ProviderManager, 'writeJournal' | 'meter'>;
export type JournalOptions = {
  random?: () => number;
  metaFile?: string;
  onAutoWritten?: (entry: { day: string; mode: JournalMode }) => void;
};
const hour = 3600_000;
const retryBackoff = 20 * 60_000;
const dailyCap = 4;

function frontPage(input: Omit<FrontPage, 'dedication'>, today: string): FrontPage | undefined {
  if (!input || !printable(input.name, 16) || input.name.includes('\n') ||
      (input.met !== '' && (!validDay(input.met) || input.met > today)) ||
      !Array.isArray(input.dates) || input.dates.length > 12 ||
      !input.dates.every(item => item && validDay(item.day) && printable(item.label, 24) && !item.label.includes('\n')) ||
      !printable(input.past, 400, true)) return;
  const name = input.name.trim();
  const dedication = name + '，\n' + (input.met
    ? '相识的日子，你已经替我写在这里了。往后的那些寻常日子，就由我来记吧。'
    : '第一页归你。往后，偶尔也让我把没来得及说出口的话留在这里吧。');
  return { name, met: input.met, dates: input.dates.map(({ day, label }) => ({ day, label: label.trim() })),
    past: input.past.trim(), dedication };
}

export class Journal {
  private readonly history: HistoryImport;
  private running?: { manual: boolean; controller: AbortController };
  private timer?: NodeJS.Timeout;
  private startupTimer?: NodeJS.Timeout;
  private next = 0;
  private closed = false;
  private readonly attempted = new Map<string, number>();
  private unread = false;
  private readonly unsaid = new Map<string, string[]>();
  private lastAttemptAt?: number;
  private lastOutcome?: string;

  constructor(private readonly store: Store, private readonly memory: SharedMemory,
              private readonly writer: Writer, private readonly allowed: (manual: boolean) => boolean,
              private readonly currentPlan: (ref: string) => boolean, private readonly changed: () => void,
              private readonly now = Date.now, private readonly options: JournalOptions = {}) {
    this.history = new HistoryImport(store, memory, now);
    this.loadMeta();
  }

  private loadMeta() {
    const file = this.options.metaFile;
    if (!file || !existsSync(file)) return;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as { unread?: boolean; unsaid?: Record<string, string[]> };
      this.unread = parsed.unread === true;
      if (parsed.unsaid && typeof parsed.unsaid === 'object') {
        for (const [day, list] of Object.entries(parsed.unsaid)) {
          if (Array.isArray(list)) {
            const clean = list.filter((s): s is string => typeof s === 'string' && !!s.trim()).slice(0, 4);
            if (clean.length) this.unsaid.set(day, clean);
          }
        }
      }
    } catch { /* Ignore unreadable optional sidecar. */ }
  }

  private saveMeta() {
    const file = this.options.metaFile;
    if (!file) return;
    if (!this.unread && !this.unsaid.size && !existsSync(file)) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const unsaidObj: Record<string, string[]> = {};
      for (const [day, list] of this.unsaid) if (list.length) unsaidObj[day] = list;
      writeFileSync(file, JSON.stringify({ unread: this.unread, unsaid: unsaidObj }), 'utf8');
    } catch { /* Optional sidecar must not break journal flow. */ }
  }

  recordUnsaid(seed: string, day = localDay(this.now())) {
    const text = seed.trim();
    if (!text || text.length > 96 || !validDay(day)) return;
    const cutoff = localDay(this.now() - 7 * 86_400_000);
    for (const k of this.unsaid.keys()) if (k < cutoff) this.unsaid.delete(k);
    const list = this.unsaid.get(day) ?? [];
    if (!list.includes(text)) {
      list.push(text);
      if (list.length > 4) list.shift();
      this.unsaid.set(day, list);
      this.saveMeta();
    }
  }

  getUnread() {
    return this.unread;
  }

  markRead() {
    if (!this.unread) return;
    this.unread = false;
    this.saveMeta();
  }

  // A bad ledger must stop online writing without breaking local edits or
  // making a successful deletion appear to have failed.
  private dailyCount(retryWrite = false): number | null {
    try {
      let snapshot = this.writer.meter.snapshot();
      if (retryWrite && snapshot.writeError) {
        this.writer.meter.retryWrite?.();
        snapshot = this.writer.meter.snapshot();
      }
      return snapshot.writeError ? null : snapshot.diary ?? 0;
    } catch { return null; }
  }

  getStatus(): JournalStatus {
    const now = this.now();
    const today = localDay(now);
    let todayMaterials = 0;
    try {
      todayMaterials = materials(this.memory, this.store.getSettings(), today, this.currentPlan).length;
    } catch { todayMaterials = 0; }
    let unsaidCount = 0;
    for (const list of this.unsaid.values()) unsaidCount += list.length;
    return {
      todayMaterials,
      ...(this.lastAttemptAt !== undefined ? { lastAttemptAt: this.lastAttemptAt } : {}),
      ...(this.lastOutcome !== undefined ? { lastOutcome: this.lastOutcome } : {}),
      unread: this.unread,
      dailyCount: this.dailyCount(),
      dailyCap,
      unsaidCount,
    };
  }

  private lastEntryDay(mode: JournalMode): string | undefined {
    try {
      return this.memory.journalView(0).entries.find(e => e.mode === mode)?.day;
    } catch { return undefined; }
  }

  private hasRecentNote(beforeDay: string): boolean {
    try {
      const sinceMs = Date.parse(beforeDay) - 14 * 86_400_000;
      const since = Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString().slice(0, 10) : '1970-01-01';
      return this.memory.journalView(0).entries
        .some(e => e.day < beforeDay && e.day >= since && e.note.trim().length > 0);
    } catch { return false; }
  }

  private milestones(front: FrontPage | undefined, entries: JournalEntry[]): JournalMilestone[] {
    const now = this.now();
    const list: JournalMilestone[] = [];
    let mems: ReturnType<SharedMemory['manageList']> = [];
    try { mems = this.memory.manageList(200, 0); } catch { mems = []; }
    const daySet = new Set<string>();
    for (const m of mems) daySet.add(m.day);
    for (const e of entries) daySet.add(e.day);
    const days = [...daySet].sort();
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
    const focusMems = mems.filter(m => m.source === 'activity' && m.summary.includes('专注'));
    if (focusMems.length >= 1) {
      list.push({
        id: 'focus-count',
        day: focusMems[0].day,
        title: '一同专注 ' + focusMems.length + ' 次',
        detail: '安静并肩度过了 ' + focusMems.length + ' 段专注时光。',
        kind: 'focus',
      });
    }
    const workMems = mems.filter(m => m.source === 'work' || m.source === 'agyWork' ||
      m.source === 'workBrief' || m.source === 'agyBrief');
    if (workMems.length >= 1) {
      list.push({
        id: 'work-count',
        day: workMems[0].day,
        title: '协力工作 ' + workMems.length + ' 轮',
        detail: '在案头陪你完成过 ' + workMems.length + ' 轮工作记录。',
        kind: 'work',
      });
    }
    return list.sort((a, b) => b.day.localeCompare(a.day));
  }

  // A timer only exists while automatic writing and at least one source are
  // explicitly enabled. It never reads transcripts or follows the reader's page.
  configure() {
    this.cancel();
    clearInterval(this.timer);
    clearTimeout(this.startupTimer);
    this.timer = undefined;
    this.startupTimer = undefined;
    const s = this.store.getSettings();
    if (!this.closed && !backgroundPaused(s) && (s.journal.diary || s.journal.essay) && diarySources(s).length) {
      this.timer = setInterval(() => { void this.tick().catch(() => { this.next = this.now() + retryBackoff; }); }, 300_000);
      this.timer.unref();
      this.startupTimer = setTimeout(() => { void this.tick().catch(() => { this.next = this.now() + retryBackoff; }); }, 90_000);
      this.startupTimer.unref();
    }
  }

  cancel() {
    this.history.cancel();
    this.running?.controller.abort();
  }

  visibility(settings: boolean, _anyPanel: boolean) {
    if (!settings) this.history.cancel();
    if (this.running?.manual && !settings) this.running.controller.abort();
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.startupTimer);
    this.cancel();
  }

  async tick() {
    const now = this.now();
    if (this.closed || this.running || now < this.next || !this.allowed(false)) return;
    const settings = this.store.getSettings();
    if (backgroundPaused(settings)) return;
    const sources = diarySources(settings);
    if (!sources.length || (!settings.journal.diary && !settings.journal.essay)) return;
    // Also covers restarts and manual attempts. The global monetary, token
    // and call ceilings are independently checked for every model attempt.
    if ((this.dailyCount(true) ?? dailyCap) >= dailyCap) return;
    const cutoffHour = settings.journal.cutoffHour ?? 21;
    const end = new Date(now);
    if (end.getHours() < cutoffHour) end.setDate(end.getDate() - 1);
    const before = localDay(end.getTime());
    // The advertised three local dates are today, yesterday and the day
    // before. Before the evening cutoff, today is not yet eligible.
    const first = new Date(now);
    first.setDate(first.getDate() - 2);
    const cutoffBackfill = localDay(first.getTime());
    for (const [key, until] of this.attempted) if (now >= until) this.attempted.delete(key);
    const modes: JournalMode[] = ['diary', 'essay'];
    // Give a recent essay an opening even when there is a backlog of old dates.
    if (this.attempted.size % 2) modes.reverse();
    const rand = this.options.random ?? Math.random;
    for (const mode of modes) {
      if (!settings.journal[mode]) continue;
      for (const day of this.memory.journalDays(sources, mode, before, 3)) {
        if (day < cutoffBackfill) continue;
        const key = mode + day;
        if (this.attempted.has(key)) continue;
        const dayRows = materials(this.memory, settings, day, this.currentPlan);
        if (!dayRows.length) continue;
        if (mode === 'essay') {
          const lastEssay = this.lastEntryDay('essay');
          if (lastEssay && Date.parse(day) - Date.parse(lastEssay) < 2 * 86_400_000) continue;
          const hasUnsaid = (this.unsaid.get(day)?.length ?? 0) > 0;
          const hasRecentNote = this.hasRecentNote(day);
          if (dayRows.length < 2 && !hasUnsaid && !hasRecentNote) continue;
          if (rand() < 0.25) {
            this.attempted.set(key, now + 24 * hour);
            continue;
          }
        }
        const saved = await this.write(day, mode, false);
        this.lastAttemptAt = this.now();
        this.lastOutcome = saved.ok ? '已自动落笔' : saved.notice;
        if (saved.ok) {
          this.attempted.set(key, now + 24 * hour);
          this.next = now + hour;
          this.unread = true;
          this.unsaid.delete(day);
          this.saveMeta();
          this.changed();
          this.options.onAutoWritten?.({ day, mode });
        } else if ('permanent' in saved && saved.permanent) {
          this.attempted.set(key, now + 24 * hour);
          this.next = now + hour;
        } else {
          this.attempted.set(key, now + retryBackoff);
          this.next = now + retryBackoff;
        }
        return;
      }
    }
  }

  private async write(day: string, mode: JournalMode, manual: boolean) {
    const no = (notice: string, permanent = false) => ({ ok: false, notice, permanent });
    if (!validDay(day) || day > localDay(this.now()) || (mode !== 'diary' && mode !== 'essay'))
      return no('请选择今天或过去的日期。', true);
    if (this.running || !this.allowed(manual)) return no('现在不方便落笔，请稍后再试。');
    const settings = this.store.getSettings();
    const version = this.store.generationVersion;
    if (backgroundPaused(settings)) return no('当前已暂停在线 AI 或资料分享。');
    if (!diarySources(settings).length) return no('请先选择主 API 并保存允许用于日记的记忆来源。');
    if (this.dailyCount(true) === null) return no('账本暂不可用，已暂停在线写作。本地手账仍可使用。');
    const rows = materials(this.memory, settings, day, this.currentPlan);
    if (!rows.length) return no('这一天没有可用于手账的经历，先留白。', true);
    if (!this.memory.canWritePage(day, mode, manual)) return no('这一天已有同类文章，或已由你删除。', true);
    // Revisit this date on the device only. Let a detail not yet explored in
    // the diary lead the essay, without treating prose as fresh evidence.
    const diary = mode === 'essay' ? this.memory.reread(day, rows) : undefined;
    if (diary) {
      const discussed = (text: string) => {
        const parts = text.match(/[\p{L}]{3,}/gu) ?? [];
        return parts.some(part => {
          for (let i = 0; i <= part.length - 3; i++) if (diary.includes(part.slice(i, i + 3))) return true;
          return false;
        });
      };
      rows.sort((a, b) => Number(discussed(a.summary)) - Number(discussed(b.summary)));
    }
    const controller = new AbortController();
    this.running = { controller, manual };
    const valid = () => {
      if (this.closed || controller.signal.aborted || !this.allowed(manual) ||
          this.store.generationVersion !== version) return false;
      const live = this.store.getSettings();
      return !backgroundPaused(live) && (manual || live.journal[mode]) &&
        rows.every(row => row.at <= this.now() && this.now() < row.expires &&
          mayShareMemory(live, row.source, 'diary', 'primary') &&
          (row.source !== 'schedule' || this.currentPlan(row.ref)));
    };
    try {
      if (!valid()) return no('分享权限或资料已变化，本次未写入。');
      const { request, backup } = journalRequest(mode, day, settings, rows);
      const result = await this.writer.writeJournal(settings, request, backup, manual, controller.signal, valid);
      if (!result || !valid()) return no('这次写作已中止，没有保存新的一页。');
      const page = pageFromAnswer(result, mode, day, rows, settings.persona.userTitle);
      if (!page || (diary && diary.trim() === page.body)) return no('这次没有合适的文字，先留白。', true);
      if (!this.memory.savePage(page, rows, manual)) return no('原来的资料已有变化，本次未写入。');
      return { ok: true, notice: result.backup ? '备用模型只写下一句心愿，没有向它发送记忆。' : '露娜写好了一页。' };
    } catch (error) {
      return no(error instanceof BudgetStop ? '本次写作受用量限制，未写入。' : '这次没能写完，稍后可以再试。');
    } finally {
      this.running = undefined;
    }
  }

  async handle(action: JournalAction): Promise<JournalView> {
    if (this.closed || !action || typeof action !== 'object') throw Error('手账暂不可用。');
    const enrich = (base: JournalView, notice?: string): JournalView => ({
      ...base,
      ...(notice !== undefined ? { notice } : {}),
      status: this.getStatus(),
      milestones: this.milestones(base.front, base.entries),
    });
    const view = (notice: string): JournalView => enrich(this.memory.journalView(), notice);
    const edited = (ok: boolean) => view(ok ? '手账已更新。' : '未能更新，请核对原页和输入内容。');
    if ((action.type === 'preview' || action.type === 'import') && writingPaused(this.store.getSettings()))
      return view('已暂停新增共同记忆，恢复后才能导入。');
    switch (action.type) {
      case 'open': return enrich(this.memory.journalView(action.offset));
      case 'mark-read': this.markRead(); return enrich(this.memory.journalView());
      case 'cancel': this.cancel(); return { entries: [], notice: '已取消。' };
      case 'preview': return this.history.preview(action);
      case 'import': {
        const count = this.history.confirm(action);
        return view(count ? '已在本机导入 ' + count + ' 条旧事。' : '预览已失效或所选资料有变，未导入。');
      }
      case 'front': {
        const value = frontPage(action.value, localDay(this.now()));
        return value ? edited(this.memory.journalEdit({ type: 'front', value })) :
          view('请检查日期、字数和敏感内容，扉页尚未保存。');
      }
      case 'note':
        if (!printable(action.value, 200, true)) return view('请检查批注的长度和敏感内容。');
        return edited(this.memory.journalEdit(action));
      case 'favorite': case 'delete':
        return edited(this.memory.journalEdit(action));
      case 'write': {
        const result = await this.write(action.day, action.mode, true);
        return view(result.notice);
      }
      default: throw Error('无效的手账操作。');
    }
  }
}
