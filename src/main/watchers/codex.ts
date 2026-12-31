// SPDX-License-Identifier: MPL-2.0
import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lunaLine } from '../../shared/persona';
import type {
  LunaSettings, PlatformRunState, PlatformStatusItem, PlatformTask, WatcherPulse, WorkEvent,
} from '../../shared/types';
import type { LunaWatcher, WatcherBus } from './bus';
import { IDLE_LIMIT, expire, readRollout, type Cursor, type WorkSignal } from './codex-rollout';
import { FIRST_LINE_LIFETIME, GOAL_LIFETIME, PROGRESS_LIFETIME, RESULT_LIFETIME, WorkContext, taskExcerpt } from '../work-context';

const POLL_INTERVAL_MS = 2000;
const RECHECK_MS = 10_000;
const QUIET_MS = 60_000;
const title: Record<PlatformRunState, string> = {
  running: '正在干活', waiting: '等待后续', idle: '待命中', error: '遇到异常', offline: '未连接',
};

// A thread resumed today can still be stored under its original date.
// Enumerate asynchronously and stat in small batches, without following links.
async function* files(dir: string, depth = 0): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory() && depth < 4) yield* files(file, depth + 1);
    else if (entry.isFile() && /^rollout-.*\.jsonl$/i.test(entry.name)) yield file;
  }
}

interface Sample {
  file: string;
  cursor?: Cursor;
  dormant?: Pick<Cursor, 'size' | 'inode'>;
  unreadable?: boolean;
  results: PlatformTask[];
  pulses?: WatcherPulse[];
}

type Excerpt = { text?: string; at: number };
type ResultExcerpt = { text: string; until: number };

// Resolve only explicit session metadata. Neither a shared workspace, matching
// turn names nor overlapping timestamps can establish a parent relationship.
function childTree(cursors: Map<string, Cursor>) {
  const sessions = new Map<string, Cursor | undefined>();
  for (const c of cursors.values()) {
    if (c.active && c.session) sessions.set(c.session, sessions.has(c.session) ? undefined : c);
  }
  function root(current: Cursor) {
    const seen = new Set<Cursor>();
    while (current.active && current.active.waiting !== 'cancelling') {
      const turn = current.active;
      if (current.session && sessions.get(current.session) !== current) return;
      if (!current.child) return turn.id;
      if (!current.parentSession || seen.has(current)) return;
      seen.add(current);
      const parent = sessions.get(current.parentSession);
      if (!parent?.active || (current.parentTurn && current.parentTurn !== parent.active.key)) return;
      if (turn.directParent !== undefined && turn.directParent !== parent.active.id) return;
      // On cold start a previous turn's child may still be open. Compare
      // explicit event times only, never modification times from two files.
      if (turn.dated && parent.active.dated && turn.startedAt < parent.active.startedAt) return;
      turn.directParent = parent.active.id;
      current = parent;
    }
  }

  let count = 0;
  const roots = new Map<string, string>();
  for (const cursor of cursors.values()) {
    const turn = cursor.active;
    if (!turn) continue;
    // A legacy explicit child marker can supply a count, never a reward.
    if (cursor.child && !cursor.parentSession) {
      if (cursor.explicitChild && turn.waiting !== 'cancelling') count++;
      continue;
    }
    const id = root(cursor);
    if (id) {
      roots.set(turn.id, id);
      if (cursor.child) count++;
    } else if (cursor.child) turn.directParent = null;
  }
  return { count, roots };
}

/** Read-only. No session contents or file names are forwarded to the renderer. */
export class CodexWatcher implements LunaWatcher {
  readonly id = 'codex';
  private timer?: NodeJS.Timeout;
  private directory?: FSWatcher;
  private changed = true;
  private pending?: Promise<void>;
  private epoch = 0;
  private sequence = 0;
  private eventSequence = 0;
  private baseline = 0;
  private cursors = new Map<string, Cursor>();
  private dormant = new Map<string, NonNullable<Sample['dormant']>>();
  private lastScan = 0;
  private lastBubbleAt = 0;
  private readonly hint = new WorkContext();
  private grant?: { since: number };
  private readonly progress = new WorkContext();
  private stepGrant?: { since: number };
  private multi = false;
  private resultGrant?: object;
  #result?: { id: string; at: number; goal?: ResultExcerpt; step?: ResultExcerpt };
  #resultTimer?: NodeJS.Timeout;
  private status: PlatformStatusItem = {
    connected: false, state: 'offline', title: '未检测到本地会话',
    detail: '等待 Codex 活动', updatedAt: Date.now(), tasks: [],
  };

  constructor(
    private readonly bus: WatcherBus,
    private readonly getSettings: () => LunaSettings,
    private readonly onStatusChange: (item: PlatformStatusItem, pulses?: WatcherPulse[]) => void,
    private readonly sessionsDir = path.join(os.homedir(), '.codex', 'sessions'),
  ) {}

  getStatus(): PlatformStatusItem {
    const { workEvent } = this.status;
    return { ...this.status, ...(workEvent && { workEvent: { ...workEvent } }),
      tasks: this.status.tasks?.map(task => ({ ...task })) };
  }

  private syncConsent() {
    const settings = this.getSettings();
    const multi = settings.remarks?.readCodexGoals === true;
    const keepResult = settings.watchers.codexEnabled && (multi || settings.remarks?.shareCodexContext === true);
    if (keepResult) this.resultGrant ??= {};
    else if (this.resultGrant) {
      this.resultGrant = undefined;
      this.clearResult();
    }
    if (this.multi !== multi) {
      this.multi = multi;
      this.grant = this.stepGrant = undefined;
      this.hint.track();
      this.progress.track();
      this.clearResult();
    }
    if (settings.watchers.codexEnabled && settings.remarks?.readCodex === true) {
      this.grant ??= { since: Date.now() };
    } else {
      if (this.grant) this.clearResult();
      this.grant = undefined;
      this.hint.track();
    }
    if (settings.watchers.codexEnabled && settings.remarks?.readCodexSteps === true) {
      this.stepGrant ??= { since: Date.now() };
    } else {
      if (this.stepGrant) this.clearResult();
      this.stepGrant = undefined;
      this.progress.track();
    }
  }

  taskHint(id?: string) {
    this.syncConsent();
    return this.hint.read(id);
  }

  taskHintVersion() {
    this.syncConsent();
    return this.hint.version();
  }

  stepHint(id?: string) {
    this.syncConsent();
    return this.progress.read(id);
  }

  stepHintVersion() {
    this.syncConsent();
    return this.progress.version();
  }

  private clearResult() {
    clearTimeout(this.#resultTimer);
    this.#result = undefined;
  }

  private pruneResult() {
    const result = this.#result;
    if (!result) return;
    const now = Date.now();
    if (now < result.at || now - result.at >= RESULT_LIFETIME) return this.clearResult();
    if (result.goal && now >= result.goal.until) delete result.goal;
    if (result.step && now >= result.step.until) delete result.step;
    if (!result.goal && !result.step) return this.clearResult();
    const until = Math.min(result.at + RESULT_LIFETIME, result.goal?.until ?? Infinity, result.step?.until ?? Infinity);
    clearTimeout(this.#resultTimer);
    this.#resultTimer = setTimeout(() => this.pruneResult(), until - now);
    this.#resultTimer.unref();
    return result;
  }

  // Separate from the live slots so a finished goal can never be reused as
  // another turn's input. No turn text is broadcast with platform snapshots.
  recentWork(id: string) {
    this.syncConsent();
    const result = this.pruneResult();
    if (!result || result.id !== id || !this.status.connected) return;
    return { goal: result.goal?.text, step: result.step?.text };
  }

  start(): void {
    this.stop();
    this.reconfigure();
  }

  stop(): void {
    this.clearResult();
    this.resultGrant = undefined;
    this.grant = undefined;
    this.hint.track();
    this.stepGrant = undefined;
    this.progress.track();
    this.baseline = 0;
    delete this.status.workEvent;
    clearInterval(this.timer);
    this.timer = undefined;
    this.directory?.close();
    this.directory = undefined;
    this.changed = true;
    this.epoch++;
    this.pending = undefined;
    this.cursors.clear();
    this.dormant.clear();
    this.lastScan = 0;
  }

  reconfigure(): void {
    this.syncConsent();
    if (!this.getSettings().watchers.codexEnabled) {
      this.stop();
      this.offline('监听已关闭', '可在设置中重新开启');
      return;
    }
    if (!this.timer) this.timer = setInterval(() => this.tick(), POLL_INTERVAL_MS);
    this.changed = true;
    this.tick();
  }

  private tick(): void {
    if (this.pending) return;
    if (!this.directory) {
      try {
        // Notifications are only hints. Never use a path from a watch callback.
        const w = watch(this.sessionsDir, { recursive: true, persistent: false }, () => { this.changed = true; });
        this.directory = w;
        w.on('error', () => {
          w.close();
          if (this.directory === w) this.directory = undefined;
        });
      } catch { /* Missing directory or unsupported volume: use polling. */ }
    }
    const busy = this.status.state === 'running' || this.status.state === 'waiting' || this.status.activeSubagents;
    // Scan on changes, while timing out work, and periodically in case the
    // native notification queue overflowed. Skip repeated idle archive walks.
    if (this.directory && !this.changed && !busy && !this.status.tasks?.length &&
        Date.now() - this.lastScan < RECHECK_MS) return;
    this.changed = false;
    void this.refresh();
  }

  /** Single injectable, read-only sample. Tests never start a real timer. */
  async refresh(): Promise<void> {
    if (!this.getSettings().watchers.codexEnabled) {
      this.reconfigure();
      return;
    }
    if (this.pending) return this.pending;
    const epoch = this.epoch;
    this.pending = this.poll(epoch).finally(() => {
      if (epoch === this.epoch) this.pending = undefined;
    });
    return this.pending;
  }

  private async sample(file: string, now: number, epoch: number, signal?: WorkSignal): Promise<Sample> {
    const previous = this.cursors.get(file);
    try {
      const { mtimeMs, size, ino } = await stat(file);
      if (epoch !== this.epoch) return { file, results: [] };
      const baseline = previous ?? this.dormant.get(file);
      const grew = baseline?.inode === ino && size > baseline.size;
      const unchanged = previous?.inode === ino && previous.size === size;
      // A writer may keep its handle open and the reported last-write time
      // can lag behind the bytes. Growth permits a read, never a task by itself.
      const observed = grew ? now : unchanged && previous.diskTime === mtimeMs
        ? previous.mtime : mtimeMs;
      if (!size || now - observed > IDLE_LIMIT) {
        // Keep the byte offset after a timeout. A late token counter must not
        // revive the same turn, even when its original start is still in tail.
        if (unchanged) return {
          file, cursor: { ...expire(previous), mtime: observed, diskTime: mtimeMs }, results: [],
        };
        return { file, dormant: { size, inode: ino }, results: [] };
      }
      if (unchanged)
        return { file, cursor: { ...previous, mtime: observed, diskTime: mtimeMs }, results: [] };
      const prior = previous?.child && now - previous.mtime > IDLE_LIMIT ? expire(previous) : previous;
      const snapshot = await readRollout(file, ino, size, observed, prior,
        this.lastScan || Infinity, () => 'c' + ++this.sequence, signal);
      if (epoch === this.epoch && snapshot.cursor.size < size) this.changed = true;
      snapshot.cursor.diskTime = mtimeMs;
      return { file, ...snapshot };
    } catch {
      // Deletion, rotation or a locked file is never evidence of success.
      return { file, unreadable: true, results: [] };
    }
  }

  private async poll(epoch: number) {
    const now = Date.now();
    this.syncConsent();
    const { grant, stepGrant, multi, resultGrant } = this;
    const goalLifetime = multi ? GOAL_LIFETIME : FIRST_LINE_LIFETIME;
    // No baseline scans or pre-consent turns. A revoked/reopened permission
    // invalidates any pending read, including reads in the same millisecond.
    const excerpts = new Map<string, Excerpt>();
    const steps = new Map<string, Excerpt>();
    const finished = new Map<string, number>();
    const selected = this.getSettings().remarks?.codexEvents;
    const accepts = (kind: WorkEvent['kind']) => !selected?.length ||
      selected.includes(kind === 'prompt' || kind === 'step' ? kind : 'result');
    const prior = this.status.workEvent;
    let redirected = false;
    const batchEvents = new Map<string, Omit<WorkEvent, 'seq'>>();
    const signal: WorkSignal | undefined = this.lastScan ? (id, kind, start, at, payload) => {
      if (at < this.baseline || at > Date.now() || epoch !== this.epoch) return;
      // A new user direction supersedes the previous progress, even when
      // reading user text isn't allowed. Never carry it onto a later step.
      if (kind === 'prompt') {
        if (prior?.id === id) redirected = true;
        batchEvents.delete(id);
        steps.set(id, { at });
        if (grant && grant === this.grant && start > grant.since)
          excerpts.set(id, { text: taskExcerpt(payload?.message, multi), at });
      } else if (kind === 'step' && stepGrant && stepGrant === this.stepGrant && start > stepGrant.since) {
        steps.set(id, { text: taskExcerpt(payload?.message, multi, true), at });
      } else if (kind === 'done' || kind === 'error') {
        finished.set(id, at);
      }
      // A prompt replaces an earlier step, even if only the next progress
      // message is selected. An unselected step cannot displace a prompt.
      if (accepts(kind) && (kind !== 'step' || batchEvents.get(id)?.kind !== 'prompt'))
        batchEvents.set(id, { id, kind, at });
    } : undefined;
    const next = new Map<string, Cursor>();
    const dormant = new Map<string, NonNullable<Sample['dormant']>>();
    const tasks: PlatformTask[] = [];
    const pulses: WatcherPulse[] = [];
    const batch: Promise<Sample>[] = [];
    let found = false;
    let unreadable = false;
    const flush = async () => {
      for (const sample of await Promise.all(batch.splice(0))) {
        const { file, cursor, results } = sample;
        if (sample.dormant) dormant.set(file, sample.dormant);
        if (sample.unreadable) unreadable = true;
        if (!cursor) continue;
        next.set(file, cursor);
        tasks.push(...results);
        if (sample.pulses) pulses.push(...sample.pulses);
      }
    };
    for await (const file of files(this.sessionsDir)) {
      if (epoch !== this.epoch) return;
      found = true;
      batch.push(this.sample(file, now, epoch, signal));
      if (batch.length >= 16) await flush();
    }
    await flush();
    if (epoch !== this.epoch) return;
    const first = !this.lastScan;
    if (first) this.baseline = now;
    this.lastScan = now;
    for (const [file, previous] of this.cursors) {
      if (previous.child) continue;
      const active = previous.active;
      const id = active?.id;
      if (id && id !== next.get(file)?.active?.id && !tasks.some(t => t.id === id))
        tasks.push({ id, state: 'unknown' });
    }
    this.cursors = next;
    this.dormant = dormant;
    const { count: activeSubagents, roots } = childTree(next);
    const latest = [...next.values()].filter(c => !c.child && now - c.mtime <= IDLE_LIMIT)
      .sort((a, b) => b.mtime - a.mtime);
    for (const cursor of latest) {
      if (!cursor.active) continue;
      const { id, waiting } = cursor.active;
      const waitingKind = waiting ?? (now - cursor.mtime > QUIET_MS ? 'quiet' : undefined);
      tasks.push(waitingKind ? { id, state: 'waiting', waitingKind } : { id, state: 'running' });
    }
    this.syncConsent();
    if (unreadable || !found || tasks.length) this.clearResult();
    const single = tasks.length === 1 ? tasks[0] : undefined;
    if (found && !unreadable && resultGrant && resultGrant === this.resultGrant && single &&
        (single.state === 'done' || single.state === 'error') && finished.has(single.id)) {
      const id = single.id, at = finished.get(id)!;
      // A later, filtered instruction supersedes the previous text, even
      // when it and the terminal event arrive in the same poll.
      const read = (slot: WorkContext, fresh: Excerpt | undefined, max: number) =>
        !fresh ? slot.current(id) : fresh.text && fresh.at <= at ? { text: fresh.text, until: fresh.at + max } : undefined;
      this.#result = {
        id, at,
        goal: grant && grant === this.grant ? read(this.hint, excerpts.get(id), goalLifetime) : undefined,
        step: stepGrant && stepGrant === this.stepGrant ? read(this.progress, steps.get(id), PROGRESS_LIFETIME) : undefined,
      };
      this.pruneResult();
    }
    const activeTasks = tasks.filter(t => t.state === 'running');
    this.hint.track(grant && grant === this.grant && !unreadable ? activeTasks : undefined);
    if (grant && grant === this.grant && !unreadable) {
      for (const [id, excerpt] of excerpts) this.hint.set(id, excerpt.text, excerpt.at, goalLifetime);
    }
    this.progress.track(stepGrant && stepGrant === this.stepGrant && !unreadable ? activeTasks : undefined);
    if (stepGrant && stepGrant === this.stepGrant && !unreadable) {
      for (const [id, step] of steps) this.progress.set(id, step.text, step.at, PROGRESS_LIFETIME);
    }
    if (!found) {
      this.offline('未找到本地记录', '尚未检测到 Codex 会话日志', tasks);
      return;
    }
    const working = tasks.find(t => t.state === 'running') ?? tasks.find(t => t.waitingKind === 'approval')
      ?? tasks.find(t => t.state === 'waiting');
    const current = (working && latest.find(c => c.active?.id === working.id)) ?? latest[0];
    const state: PlatformRunState = working?.state === 'running' ? 'running'
      : working ? 'waiting' : current?.result === 'error' ? 'error' : 'idle';
    const workspace = current?.workspace ?? 'Codex 会话';
    const label = state === 'running' ? '正在处理' : state === 'waiting'
      ? (working?.waitingKind === 'approval' ? '等待答复'
        : working?.waitingKind === 'cancelling' ? '正在取消' : '暂时没有新进度')
      : state === 'error' ? '任务异常' : current?.result === 'cancel' ? '已中止'
      : current?.result === 'done' ? '已完成' : '上次任务已结束';
    const detail = !current ? (unreadable ? '会话记录暂时无法读取'
      : [...next.values()].some(c => c.child && now - c.mtime <= IDLE_LIMIT)
        ? '近期只检测到子任务' : '近 10 分钟未检测到会话写入')
      : !working && current.compacted ? '已检测到上下文压缩，暂无活动任务'
      : !working && !current.result && !current.ended.length ? '有近期写入，未识别到任务'
      : label + ' · ' + workspace;
    const before = this.status.state;
    const approval = working?.waitingKind === 'approval' && (before !== 'waiting' ||
      !this.status.tasks?.some(t => t.id === working.id && t.waitingKind === 'approval'));
    const running = new Set(tasks.filter(t => t.state === 'running').map(t => t.id));
    // One event per push. Do not replay a superseded task, a stale step
    // after a result, or any baseline records on a reconnect.
    const event = [...batchEvents.values()].filter(e => e.kind === 'prompt' || e.kind === 'step'
      ? running.has(e.id) : (!selected?.length || !working) && tasks.some(t => t.id === e.id && t.state === e.kind))
      .sort((a, b) => Number(b.kind === 'prompt') - Number(a.kind === 'prompt') || b.at - a.at)[0];
    const keep = prior && accepts(prior.kind) && (prior.kind === 'step' || prior.kind === 'prompt'
      ? running.has(prior.id) && !redirected : !tasks.length);
    // Consecutive public notes update the private excerpt, but share one
    // request window. Never extend its original timestamp or cross a prompt.
    const follows = selected?.length && keep && prior?.id === event?.id && event?.kind === 'step' &&
      prior && (prior.kind === 'prompt' || prior.kind === 'step') && event.at >= prior.at ? prior : undefined;
    const merge = follows?.kind === 'step' && event && event.at - follows.at < 20_000;
    const workEvent = merge ? follows : event ? {
      ...event, seq: ++this.eventSequence, ...(follows && { continues: follows.continues ?? follows.seq }),
    } : keep ? prior : undefined;
    const currentPulses: WatcherPulse[] = [];
    if (!first) for (const pulse of pulses) {
      const parentId = pulse.kind === 'subagent_done' ? roots.get(pulse.parentId) : pulse.parentId;
      if (parentId && running.has(parentId)) currentPulses.push({ ...pulse, parentId });
    }
    this.updateStatus({
      connected: true, state, title: title[state], detail, updatedAt: current?.mtime ?? now, tasks, activeSubagents,
      ...(workEvent && { workEvent }),
    }, currentPulses);
    if (first) return;
    // Never congratulate on silence, cancellation, disconnect or implicit idle.
    const done = tasks.length > 0 && tasks.every(t => t.state === 'done');
    const failed = !working && tasks.some(t => t.state === 'error');
    if (state === 'running' && before !== state) {
      this.bus.publish({
        source: 'codex', status: state, title: 'Codex 开始处理（' + workspace + '）',
        summary: detail, moodHint: 'thinking', priority: 'low', timestamp: now,
      });
    } else if (done || failed || approval) {
      const settings = this.getSettings();
      const show = settings.watchers.announceTaskBubbles && now - this.lastBubbleAt > 12_000;
      if (show) this.lastBubbleAt = now;
      const lines: [string, string, string] = done ? [
        'Codex 已经做完了。来，陪我一起挑挑毛病？',
        'Codex 交卷了。{user}这回可别只看最后一行。',
        'Codex 做好了。等你腾出手，我们一起看吧。',
      ] : failed ? [
        'Codex 那边出了点岔子。{user}先别急，我们一起瞧瞧。',
        'Codex 出错了。先看一眼报错，别急着怪自己。',
        'Codex 那边遇到问题了。慢慢来，我陪你找原因。',
      ] : [
        'Codex 在等答复呢。这一回，得由{user}拿主意了。',
        'Codex 等着你发话呢。看仔细了再答复。',
        'Codex 在等你答复。想好了再回，不急。',
      ];
      this.bus.publish({
        source: 'codex', status: done ? 'idle' : failed ? 'error' : 'waiting',
        title: 'Codex ' + (done ? '已完成' : failed ? '遇到异常' : '等待答复'),
        summary: detail, moodHint: done ? 'smug' : failed ? 'annoyed' : 'surprised',
        bubbleText: show ? lunaLine(settings.persona, ...lines) : undefined,
        priority: done ? 'normal' : 'high', timestamp: now,
      });
    }
  }

  private offline(title: string, detail: string, tasks: PlatformTask[] = []) {
    this.updateStatus({ connected: false, state: 'offline', title, detail, updatedAt: Date.now(), tasks, activeSubagents: 0 });
  }

  private updateStatus(next: PlatformStatusItem, pulses: WatcherPulse[] = []): void {
    const changed = this.status.connected !== next.connected ||
      this.status.workEvent?.seq !== next.workEvent?.seq ||
      this.status.activeSubagents !== next.activeSubagents ||
      this.status.state !== next.state || this.status.title !== next.title ||
      this.status.detail !== next.detail || JSON.stringify(this.status.tasks) !== JSON.stringify(next.tasks);
    this.status = next;
    if (changed || pulses.length) this.onStatusChange(this.getStatus(), pulses);
  }
}
