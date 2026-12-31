// SPDX-License-Identifier: MPL-2.0
import { writingPaused } from '../../shared/pauses';
import { randomUUID } from 'node:crypto';
import { touchNames, type ChatPetEvent } from '../../shared/chat-context';
import type { EntertainmentSignal } from '../../shared/entertainment';
import { memoryAccess, type MemorySource } from '../../shared/memory-policy';
import { localDay } from '../../shared/schedule';
import type { LunaSettings, PlatformStatusItem, WorkSource } from '../../shared/types';
import type { ScheduleItem } from '../schedule-rules';
import { taskExcerpt } from '../work-context';
import type { MemoryEntry, MemoryRecord, SharedMemory } from './index';
import { privateTurn, reference, sensitive } from './companion';

const minute = 60_000;
type Sample = { count: number; last: number };
const safe = (text: string) => !privateTurn.test(text) && !sensitive.test(text) &&
  text.length <= 72 && taskExcerpt(text) === text.normalize('NFKC');
export const scheduleRef = (item: ScheduleItem) => reference('schedule/' + item.id, String(item.memoryRevision ?? 0));
const dailyRef = (source: 'activity' | 'time', tag: string, day: string) =>
  reference('daily/' + source + '/' + tag, day);
const focusHabit = '我们一起度过了几段专注计时';
const focusEvent = '今天一起完成了一段专注计时';

// Older builds also used activity for individual touches and completed jobs.
// Their opaque refs survive edits and restore. Only a known focus record may
// use activity permissions, even if a legacy summary was later corrected.
export function knownSceneOrigin(row: Pick<MemoryRecord, 'source' | 'evidence' | 'kind' | 'summary' | 'ref' | 'day' | 'corrected'>) {
  if (row.source !== 'activity') return true;
  if (row.evidence === 'aggregate') return row.kind === 'habit' && row.summary === focusHabit;
  return row.evidence === 'observed' && row.kind === 'event' && row.ref === dailyRef('activity', 'focus', row.day) &&
    (row.summary === focusEvent || row.corrected === true);
}

// Consume existing, post-exclusion events only. No timer, model request,
// history scan, click log, playback list or access to the underlying watchers.
export class SceneMemory {
  private samples = new Map<string, Sample>();
  private media = new Map<MemorySource, string>();
  private readonly seen: Partial<Record<WorkSource, number>> = {};
  private since: number;

  constructor(private readonly db: SharedMemory, private readonly settings: () => LunaSettings,
              private readonly available: () => boolean, private readonly now = Date.now) {
    this.since = now();
  }

  reset() {
    this.samples.clear();
    this.media.clear();
    this.since = this.now();
  }

  softReset() {
    this.media.clear();
    this.since = this.now();
  }

  private enabled(source: MemorySource) {
    return this.available() && !writingPaused(this.settings()) && memoryAccess(this.settings(), source).remember;
  }

  private saveDaily(source: 'activity' | 'time', tag: string, summary: string) {
    if (!this.enabled(source)) return;
    const at = this.now();
    const day = localDay(at);
    const ref = dailyRef(source, tag, day);
    try {
      if (this.db.search({ source, day, keyword: summary, limit: 1 }).length) return;
      const ticket = this.db.begin({ source, at, ref, offsetMinutes: -new Date(at).getTimezoneOffset(),
        evidence: 'observed' });
      if (ticket) this.db.commit(ticket, { kind: 'event', summary });
    } catch { /* Optional recording must not break a reminder, touch or work notification. */ }
  }

  private save(source: MemorySource, entry: MemoryEntry, ref: string = randomUUID()) {
    if (!this.enabled(source)) return;
    const at = this.now();
    try {
      if (source !== 'schedule' && this.db.search({ source, keyword: entry.summary, limit: 1 }).length) return;
      const ticket = this.db.begin({ source, at, ref, offsetMinutes: -new Date(at).getTimezoneOffset(),
        evidence: entry.kind === 'habit' ? 'aggregate' : 'observed' });
      if (ticket) this.db.commit(ticket, entry);
    } catch { /* Optional recording must not break a reminder, touch or work notification. */ }
  }

  private count(source: MemorySource, summary: string, gap: number) {
    const key = source + '/' + summary;
    const now = this.now();
    const item = this.samples.get(key) ?? { count: 0, last: -Infinity };
    if (now - item.last < gap) return 0;
    if (now - item.last > 7 * 86400000) item.count = 0;
    if (!item.count && this.samples.size >= 32) this.samples.delete(this.samples.keys().next().value!);
    this.samples.set(key, { count: item.count + 1, last: now });
    if (item.count === 2) this.save(source, { kind: 'habit', summary });
    return item.count + 1;
  }

  touch(event: ChatPetEvent) {
    if (event?.kind !== 'touch' || !this.enabled('touch') ||
        typeof event.id !== 'string' || !Object.hasOwn(touchNames, event.id)) return;
    this.count('touch', '相处时有过几次' + touchNames[event.id] + '的互动', 5 * minute);
  }

  chat() {
    if (!this.enabled('time')) return;
    const hour = new Date(this.now()).getHours();
    const period = hour < 5 ? '凌晨' : hour < 11 ? '上午' : hour < 14 ? '中午' : hour < 18 ? '下午' : '晚上';
    const summary = '我们有几次在' + period + '聊天';
    if (this.count('time', summary, 30 * minute) >= 2) {
      this.saveDaily('time', 'chat-' + period, '今天在' + period + '聊了会儿天');
    }
  }

  focusEnd() {
    if (this.enabled('activity') && this.settings().watchers.focusEnabled) {
      this.count('activity', focusHabit, minute);
      this.saveDaily('activity', 'focus', focusEvent);
    }
  }

  entertainment(signal: EntertainmentSignal) {
    for (const scene of ['music', 'video', 'game'] as const) {
      if (!signal[scene] || !this.enabled(scene)) { this.media.delete(scene); continue; }
      const label = scene === 'game' ? signal.gameName :
        signal.metadata?.scene === scene ? signal.metadata.title : undefined;
      if (!label || !safe(label)) { this.media.delete(scene); continue; }
      if (this.media.get(scene) === label) continue;
      this.media.set(scene, label);
      const name = { music: '音乐', video: '视频', game: '游戏' }[scene];
      this.count(scene, '几次相伴时出现过' + name + '《' + label + '》', 15 * minute);
    }
  }

  work(source: WorkSource, state: PlatformStatusItem, brief: () => string | undefined) {
    const event = state.workEvent;
    if (!event || this.seen[source] === event.seq) return;
    this.seen[source] = event.seq;
    if (!state.connected || event.at < this.since || this.now() < event.at || this.now() - event.at > 30_000) return;
    const codex = source === 'codex';
    const overview = codex ? 'work' : 'agyWork';
    const detail = codex ? 'workBrief' : 'agyBrief';
    const name = codex ? 'Codex' : 'Antigravity';
    if (event.kind === 'done' && this.enabled(overview)) {
      this.count(overview, name + ' 有几轮工作明确回报了结束', 5 * minute);
    }
    if (event.kind !== 'prompt' || !this.enabled(detail)) return;
    const tasks = state.tasks?.filter(t => t.state === 'running' || t.state === 'waiting') ?? [];
    if (tasks.length !== 1 || tasks[0].state !== 'running' || tasks[0].id !== event.id) return;
    const text = brief();
    if (!text || !safe(text)) return;
    // Hand-entered notes are explicitly supplied. For automatically extracted
    // goals keep a category only, never a full prompt, task id or progress log.
    const topic = codex ? text.match(/插画|动画|界面|设计|文档|测试|翻译|回归验证|论文|数据分析|调试|编译|建模/)?.[0] : text;
    if (topic) this.save(detail, { kind: 'event', summary: name + ' 的任务提到过' + topic },
      reference(source + '/' + event.id, String(event.at)));
  }

  schedule(before?: ScheduleItem, after?: ScheduleItem) {
    if (before && !this.db.forgetSchedule(scheduleRef(before))) throw new Error('无法清除旧日程记忆。');
    if (!after || !this.enabled('schedule') || !safe(after.title)) return;
    const date = after.date.replace('-', '年').replace('-', '月') + '日';
    const repeat = { once: '', daily: '起每天', weekdays: '起工作日', weekends: '起周末', weekly: '起每周', monthly: '起每月' }[after.repeat];
    this.save('schedule', { kind: 'plan', summary: date + repeat + ' ' + after.time + ' 计划' + after.title },
      scheduleRef(after));
  }
}
