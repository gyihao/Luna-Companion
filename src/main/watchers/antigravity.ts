// SPDX-License-Identifier: MPL-2.0
import http from 'node:http';
import { defaultBridgePort } from '../../shared/types';
import { lunaLine } from '../../shared/persona';
import { ToolHistory, type Hook } from './antigravity-signals';
import { WorkContext, taskExcerpt } from '../work-context';

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i];
  return diff === 0;
}
import type {
  LunaSettings,
  PlatformRunState,
  PlatformStatusItem,
  PlatformTask,
  WatcherPulse,
  WorkEvent,
} from '../../shared/types';
import type { LunaWatcher, WatcherBus } from './bus';

const MAX_BODY_BYTES = 64 * 1024;
const HEARTBEAT_TTL_MS = 25_000;
const WAITING_TITLE = '等待桥接同步';
const waitingDetail = (port: number) => `请启用露娜桥接插件 · 端口 ${port}`;
const issues = {
  missing_host: ['缺少宿主地址', '插件已连接，请在 Antigravity 中重启插件'],
  invalid_host: ['宿主地址无效', '插件已连接，仅支持本机服务地址'],
  query_failed: ['状态查询失败', '插件已连接，无法读取 Antigravity 状态'],
  invalid_response: ['状态格式异常', '插件已连接，无法解析会话状态'],
} as const;

interface BridgePayload {
  conversations: Array<{ id?: string; runState?: string; updateTime?: string; parentConversationId?: string }>;
  timestamp: number;
  issue?: keyof typeof issues;
}

interface Row { state?: string; parent?: string; revision?: number }
interface Child { ownerId: string; directParent: string; started: number }

// Local allowlist for explicit results where a sender can expose them.
// ListConversations may only report running, cancelling and idle. Neither
// absence nor a transition to idle demonstrates a successful turn.
function outcome(state: string | undefined): PlatformTask['state'] {
  switch (state) {
    case 'RUN_STATE_COMPLETED':
    case 'RUN_STATE_SUCCEEDED': return 'done';
    case 'RUN_STATE_CANCELLED':
    case 'RUN_STATE_CANCELED': return 'cancel';
    case 'RUN_STATE_FAILED':
    case 'RUN_STATE_ERROR': return 'error';
    default: return 'unknown';
  }
}

export class AntigravityWatcher implements LunaWatcher {
  readonly id = 'antigravity';
  private server: http.Server | null = null;
  private boundPort = 0;
  private expiryTimer: NodeJS.Timeout | null = null;
  private lastHeartbeatAt = 0;
  private lastPacketAt = 0;
  private lastBubbleAt = -Infinity;
  private readonly hint = new WorkContext();
  // The bridge identifies conversations, not turns. Allocate a new opaque
  // key on every observed start and keep the conversation id in this process.
  private serial = 0;
  private workSeq = 0;
  private synced = false;
  private active = new Map<string, PlatformTask>();
  private revisions = new Map<string, number>();
  private rows = new Map<string, Row>();
  // Null means the parent chain broke while this child was still running.
  // Keep it excluded until the child itself leaves, even if the parent restarts.
  private children = new Map<string, Child | null>();
  private tools = new Map<string, ToolHistory>();
  // Stop can race a poll that still says RUNNING. Retire that round once.
  private stopped = new Map<string, number>();
  private status: PlatformStatusItem = {
    connected: false,
    state: 'offline',
    title: WAITING_TITLE,
    detail: waitingDetail(defaultBridgePort),
    tasks: [],
    updatedAt: Date.now(),
  };

  constructor(
    private readonly bus: WatcherBus,
    private readonly getSettings: () => LunaSettings,
    private readonly onStatusChange: (item: PlatformStatusItem, pulses?: WatcherPulse[]) => void,
    private readonly getExpectedToken?: () => string | undefined,
    private readonly publishListener?: (port?: number) => void,
  ) {}

  getStatus(): PlatformStatusItem {
    const { workEvent, ...status } = this.status;
    return { ...status, tasks: status.tasks?.map(task => ({ ...task })),
      ...(workEvent && { workEvent: { ...workEvent } }) };
  }

  // The bridge conveys states only. The optional task description must be
  // entered by the user in settings, never taken from a bridge row.
  private hintTarget() {
    const settings = this.getSettings();
    const age = Date.now() - this.lastHeartbeatAt;
    const enabled = settings.watchers.antigravityEnabled && settings.remarks?.readAntigravity === true &&
      this.status.connected && this.status.state === 'running' && age >= 0 && age <= HEARTBEAT_TTL_MS;
    // A manual hint is scoped to the only active main task. Ambiguity
    // retires it, even if the same task is the last to finish.
    const active = enabled ? this.status.tasks?.filter(t => t.state === 'running' || t.state === 'waiting') : undefined;
    return this.hint.track(active?.length === 1 ? active : undefined);
  }

  shareHint(text: string, expectedId?: string, beforePublish?: () => void): boolean {
    const id = this.hintTarget();
    if (!id || (expectedId !== undefined && expectedId !== id)) return false;
    if (text === '') { this.hint.clear(); beforePublish?.(); return true; }
    const at = Date.now();
    // set also clears an earlier hint if the new text fails the privacy filter.
    if (!this.hint.set(id, taskExcerpt(text), at)) return false;
    beforePublish?.();
    this.updateStatus({ ...this.status, updatedAt: at, workEvent: { id, at, seq: ++this.workSeq, kind: 'prompt' } });
    return true;
  }

  taskHint() {
    this.hintTarget();
    return this.hint.read();
  }

  taskHintVersion() {
    this.hintTarget();
    return this.hint.version();
  }

  start(): void {
    this.syncServerWithSettings();
    if (!this.expiryTimer) {
      this.expiryTimer = setInterval(() => this.checkHeartbeatExpiry(), 5000);
    }
  }

  reconfigure(): void {
    this.syncServerWithSettings();
    this.hintTarget();
  }

  stop(): void {
    if (this.expiryTimer) {
      clearInterval(this.expiryTimer);
      this.expiryTimer = null;
    }
    this.closeServer();
    this.disconnect();
  }

  private resetRounds(): void {
    this.synced = false;
    this.active.clear();
    this.revisions.clear();
    this.rows.clear();
    this.children.clear();
    this.tools.clear();
    this.stopped.clear();
  }

  private disconnect(title = WAITING_TITLE, detail = waitingDetail(this.getSettings().watchers.bridgePort || defaultBridgePort)): void {
    this.lastHeartbeatAt = 0;
    this.resetRounds();
    this.updateStatus({ connected: false, state: 'offline', title, detail, tasks: [], updatedAt: Date.now() });
  }

  private syncServerWithSettings(): void {
    const settings = this.getSettings();
    if (!settings.watchers.antigravityEnabled) {
      this.closeServer();
      this.disconnect('监听已关闭', '可在设置中重新开启');
      return;
    }

    const desiredPort = settings.watchers.bridgePort || defaultBridgePort;
    if (this.server && this.boundPort === desiredPort) {
      return;
    }

    this.closeServer();
    this.disconnect();
    this.startLoopbackServer(desiredPort);
  }

  private startLoopbackServer(port: number): void {
    const server = http.createServer((req, res) => {
      if (this.server !== server) {
        res.writeHead(409).end();
        return;
      }
      const urlPath = (req.url || '').split('?')[0];
      const headers = req.headers ?? {};
      // Block browser CSRF & DNS rebinding attempts against the local bridge port.
      if (headers.origin || headers['sec-fetch-site']) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }
      const hostHeader = typeof headers.host === 'string' ? headers.host.trim().toLowerCase() : '';
      if (hostHeader && !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(hostHeader)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }

      if (req.method === 'GET' && urlPath === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, app: 'Sakurakoji_Luna_Pet' }));
        return;
      }

      if (req.method === 'POST' && urlPath === '/bridge/antigravity') {
        const expected = this.getExpectedToken?.()?.trim();
        const provided = typeof headers['x-luna-bridge-token'] === 'string'
          ? headers['x-luna-bridge-token'].trim() : '';
        if (!expected || !constantTimeEqual(provided, expected)) {
          // An unrelated client with a stale token cannot retire live work.
          if (!this.status.connected) this.updateStatus({
            connected: false,
            state: 'error',
            title: '桥接鉴权未通过',
            detail: '请更新或重启露娜桥接插件以同步本机令牌',
            tasks: [],
            updatedAt: Date.now(),
          });
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];

        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false }));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });

        req.on('end', () => {
          // A request may finish after a settings change or disconnect.
          if (server !== this.server || size > MAX_BODY_BYTES) {
            if (!res.writableEnded) res.writeHead(409).end();
            return;
          }
          try {
            const raw = Buffer.concat(chunks).toString('utf-8');
            const payload = JSON.parse(raw);
            if (Object.hasOwn(payload, 'event')) {
              this.handleHook(payload);
            } else {
              this.handleBridgePayload(payload);
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false }));
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const failed = (err: NodeJS.ErrnoException) => {
      if (this.server !== server) return;
      this.closeServer();
      this.disconnect(err?.code === 'EADDRINUSE' ? '监听端口被占用' : '端口监听失败', `请检查本机端口 ${port}`);
    };
    server.on('error', failed);
    server.once('close', () => {
      if (this.server !== server) return;
      this.server = null;
      this.boundPort = 0;
      this.publishListener?.();
      this.disconnect();
    });
    server.once('listening', () => {
      // listen() can finish after stop or a port change. Never announce an
      // old server or let its close/error callbacks revoke the current one.
      if (this.server !== server) {
        try { server.close(); } catch { /* Already closed. */ }
        return;
      }
      const { antigravityEnabled, bridgePort } = this.getSettings().watchers;
      if (!antigravityEnabled || (bridgePort || defaultBridgePort) !== port) {
        this.closeServer();
        this.disconnect();
        return;
      }
      if (!this.publishListener) return;
      if (!this.getExpectedToken?.()?.trim()) {
        this.closeServer();
        this.disconnect('无法准备桥接令牌', '请检查资料目录权限后重新开启桥接');
        return;
      }
      this.publishListener(port);
    });

    // Strictly loopback only (127.0.0.1)
    this.server = server;
    this.boundPort = port;
    try { server.listen(port, '127.0.0.1'); }
    catch (error) { failed(error as NodeJS.ErrnoException); }
  }

  private closeServer(): void {
    const server = this.server;
    if (server) {
      this.server = null;
      this.boundPort = 0;
      this.publishListener?.();
      try {
        server.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  private handleBridgePayload(payload: BridgePayload): void {
    const settings = this.getSettings();
    if (!settings.watchers.antigravityEnabled) return;
    const now = Date.now();
    if (!Number.isSafeInteger(payload.timestamp) || !Array.isArray(payload.conversations)) {
      throw new TypeError('缺少桥接快照或时间戳');
    }
    // Discard old frames atomically. They must not renew the heartbeat or
    // match an old result to a newer round of the same conversation.
    if (payload.timestamp <= this.lastPacketAt || Math.abs(now - payload.timestamp) > HEARTBEAT_TTL_MS) return;
    if (payload.issue !== undefined) {
      if (typeof payload.issue !== 'string' || !Object.hasOwn(issues, payload.issue) || payload.conversations.length) {
        throw new TypeError('无效的桥接诊断');
      }
      // Receiving a diagnostic proves the plugin is alive, not that its
      // upstream is healthy. Never resolve a past turn across a blind gap.
      const [title, detail] = issues[payload.issue];
      this.resetRounds();
      this.lastHeartbeatAt = now;
      this.lastPacketAt = payload.timestamp;
      this.updateStatus({ connected: true, state: 'error', title, detail, tasks: [], updatedAt: now });
      return;
    }
    const rows = new Map<string, Row>();
    const revisions = new Map<string, number>();
    for (const row of payload.conversations) {
      const key = typeof row?.id === 'string' && row.id.trim();
      if (!key) continue;
      if (rows.has(key)) throw new TypeError('重复的桥接标识');
      const timestamp = typeof row.updateTime === 'string' ? Date.parse(row.updateTime) : NaN;
      const revision = Number.isFinite(timestamp) && timestamp <= now ? timestamp : undefined;
      const previous = this.revisions.get(key);
      if (revision !== undefined) {
        if (previous !== undefined && revision < previous) return;
        revisions.set(key, revision);
      } else if (previous !== undefined) {
        revisions.set(key, previous);
      }
      if (row.parentConversationId != null && typeof row.parentConversationId !== 'string') {
        throw new TypeError('无效的父会话标识');
      }
      rows.set(key, { state: row.runState, parent: row.parentConversationId?.trim() || undefined, revision });
    }

    // Enforce expiry even if the 5 s timer was delayed by sleep or load.
    this.checkHeartbeatExpiry();
    this.lastHeartbeatAt = now;
    this.lastPacketAt = payload.timestamp;
    this.revisions = revisions;
    for (const [key, ended] of this.stopped) {
      const row = rows.get(key);
      // If two turns straddle a poll, require evidence of a new revision
      // before accepting RUNNING again without an intervening idle frame.
      const fresh = payload.timestamp > ended && (revisions.get(key) ?? 0) > ended;
      if (row?.state === 'RUN_STATE_CANCELLING' || (row?.state === 'RUN_STATE_RUNNING' && !fresh)) {
        rows.delete(key);
      } else this.stopped.delete(key);
    }
    // A sparse row must never promote an observed child to a primary task.
    for (const [key, row] of rows) row.parent ??= this.rows.get(key)?.parent;
    const priorRows = this.rows;
    this.rows = rows;
    this.applyRows(now, payload.timestamp, priorRows);
  }

  private handleHook(input: Hook): void {
    if (!this.getSettings().watchers.antigravityEnabled) return;
    this.checkHeartbeatExpiry();
    const now = Date.now();
    const { id, timestamp } = input;
    // Hooks never establish a connection, create a task or renew a heartbeat.
    if (!this.lastHeartbeatAt || !Number.isSafeInteger(timestamp) ||
        timestamp > now || now - timestamp > 5000 || this.stopped.has(id)) return;
    const main = this.active.get(id);
    const history = main && this.tools.get(main.id);
    const child = this.children.get(id);
    const started = history?.started ?? child?.started;
    if (started === undefined || timestamp < started) return;
    if (input.event === 'PostToolUse') {
      if (!main || main.state !== 'running' || !history) return;
      const kind = history.observe(input);
      if (kind) this.updateStatus({ ...this.status, updatedAt: now }, [{ kind, parentId: main.id }]);
      return;
    }
    if (input.event !== 'Stop') return;
    const row = this.rows.get(id);
    if (!row) return;
    row.state = input.result === 'done' ? 'RUN_STATE_SUCCEEDED'
      : input.result === 'cancel' ? 'RUN_STATE_CANCELLED'
      : input.result === 'error' ? 'RUN_STATE_FAILED' : 'RUN_STATE_IDLE';
    this.stopped.set(id, timestamp);
    this.applyRows(now, timestamp);
  }

  private applyRows(now: number, observedAt: number, priorRows?: Map<string, Row>): void {
    const settings = this.getSettings();
    // Diagnostics may keep the bridge connected through a blind gap.
    // The first valid list after any gap establishes a fresh baseline only.
    const wasConnected = this.synced;
    this.synced = true;
    const wasWorking = this.active.size > 0;
    let latest: Omit<WorkEvent, 'seq'> | undefined;
    const offer = (id: string, kind: WorkEvent['kind'], at = observedAt) => {
      if (!wasConnected || at > now || now - at > HEARTBEAT_TTL_MS) return;
      if (kind === 'step') {
        const previous = this.status.workEvent;
        if (at <= (previous?.at ?? 0)) return;
        // An unselected progress tick must not invalidate a live opening remark.
        const triggers = settings.remarks?.antigravityEvents;
        if (triggers?.length && !triggers.includes('step') && previous?.kind === 'prompt' &&
            previous.id === id && now - previous.at <= 30_000) return;
      }
      if (!latest || kind === 'prompt' || (latest.kind !== 'prompt' && at > latest.at)) latest = { id, kind, at };
    };
    const rows = new Map<string, string | undefined>();
    for (const [key, row] of this.rows) if (!row.parent) rows.set(key, row.state);

    const active = new Map<string, PlatformTask>();
    const finished: PlatformTask[] = [];
    for (const [key, state] of rows) {
      if (state === 'RUN_STATE_RUNNING') {
        const previous = this.active.get(key);
        // The bridge may skip the idle frame between stopping and a new
        // request. Retire the old round silently, keeping the book open.
        if (previous?.state === 'waiting') finished.push({ id: previous.id, state: 'unknown' });
        if (previous?.state === 'running') {
          active.set(key, previous);
          // Require two dated live rows for this same task. A time carried
          // over from another turn for rollback checks is not evidence.
          const before = priorRows?.get(key)?.revision, revision = this.rows.get(key)?.revision;
          if (before !== undefined && revision !== undefined && revision > before &&
              revision >= (this.tools.get(previous.id)?.started ?? now)) offer(previous.id, 'step', revision);
        } else {
          const id = `agy-${++this.serial}`;
          active.set(key, { id, state: 'running' });
          offer(id, 'prompt');
        }
      }
    }
    for (const [key, task] of this.active) {
      if (active.has(key)) continue;
      const state = rows.get(key);
      if (state === 'RUN_STATE_CANCELLING') {
        // A stop in progress is not an approval prompt or proof of success.
        active.set(key, { ...task, state: 'waiting', waitingKind: 'cancelling' });
      } else {
        const result = outcome(state);
        finished.push({ id: task.id, state: task.state === 'waiting' && result === 'done' ? 'unknown' : result });
      }
    }
    this.active = active;
    const tools = new Map<string, ToolHistory>();
    for (const { id } of active.values()) tools.set(id, this.tools.get(id) ?? new ToolHistory(now));
    this.tools = tools;
    const pulses: WatcherPulse[] = [];
    const children = new Map<string, Child | null>();
    let activeSubagents = 0;
    for (const [key, row] of this.rows) {
      if (!row.parent) continue;
      if (row.state === 'RUN_STATE_RUNNING') children.set(key, null);
      // Require an unbroken live chain to a primary. Orphans, cycles and
      // children whose parent is stopping never count as active workers.
      let root = key;
      const seen = new Set<string>();
      while (!seen.has(root)) {
        const link = this.rows.get(root);
        if (!link?.parent || (root !== key && link.state !== 'RUN_STATE_RUNNING')) break;
        const bound = this.children.get(root);
        if (bound === null || (bound && bound.directParent !== link.parent)) break;
        seen.add(root);
        root = link.parent;
      }
      const owner = active.get(root);
      if (owner?.state !== 'running') continue;
      const prior = this.children.get(key);
      if (prior && prior.ownerId !== owner.id) continue;
      if (row.state === 'RUN_STATE_RUNNING') {
        children.set(key, prior ?? { ownerId: owner.id, directParent: row.parent, started: now });
        activeSubagents++;
      } else if (prior && outcome(row.state) === 'done') {
        pulses.push({ kind: 'subagent_done', parentId: owner.id, workedSeconds: (now - prior.started) / 1000 });
      }
    }
    this.children = children;
    const running = [...active.values()].filter(t => t.state === 'running').length;
    const failed = finished.some(t => t.state === 'error');
    const completed = finished.length > 0 && finished.every(t => t.state === 'done');
    // Simultaneous exits follow the same conservative rule as the task bubble.
    const result = finished.find(t => t.state === 'error') ?? finished.find(t => t.state === 'cancel') ??
      (completed ? finished[0] : undefined);
    if (result && (result.state === 'done' || result.state === 'cancel' || result.state === 'error'))
      offer(result.id, result.state);
    let state: PlatformRunState = 'idle';
    let title = '待命中';
    let detail = rows.size ? '桥接已连接，未发现运行中的任务' : '桥接已连接，未返回会话';
    if (running) {
      state = 'running';
      title = '正在干活';
      detail = `${running} 项任务执行中`;
    } else if (active.size || [...rows.values()].includes('RUN_STATE_CANCELLING')) {
      // A first snapshot can already be stopping. Preserve the status card,
      // without picking up a book for an unobserved round.
      state = 'waiting';
      title = '正在收尾';
      detail = '正在停止任务';
    } else if (failed) {
      state = 'error';
      title = '任务出错';
      detail = '请回到 Antigravity 查看';
    } else if (rows.size && ![...rows.values()].some(
      value => value === 'RUN_STATE_IDLE' || outcome(value) !== 'unknown',
    )) {
      title = '未识别状态';
      detail = '桥接已连接，未识别会话运行状态';
    }

    this.updateStatus({
      connected: true, state, title, detail, updatedAt: now,
      activeSubagents,
      workEvent: latest ? { ...latest, seq: ++this.workSeq } : this.status.workEvent,
      tasks: [...active.values(), ...finished].sort((a, b) => a.id.localeCompare(b.id)),
    }, pulses);

    if (!wasConnected) return;
    if (state === 'idle' && completed) {
      const allowBubble = settings.watchers.announceTaskBubbles && now - this.lastBubbleAt > 12_000;
      if (allowBubble) this.lastBubbleAt = now;
      this.bus.publish({
        source: 'antigravity', status: 'idle', title: 'Antigravity 任务已完成',
        summary: detail, moodHint: 'smug',
        bubbleText: allowBubble ? lunaLine(settings.persona,
          'Antigravity 交卷了。这回就请{user}来当主考官吧。',
          'Antigravity 交卷了。这一回，我可要挑剔些。',
          'Antigravity 做完了。你慢慢看，我陪着你。',
        ) : undefined,
        priority: 'normal', timestamp: now,
      });
    } else if (state === 'running' && !wasWorking) {
      this.bus.publish({
        source: 'antigravity', status: 'running', title: 'Antigravity 开始处理',
        summary: detail, moodHint: 'thinking', priority: 'low', timestamp: now,
      });
    }
  }

  private checkHeartbeatExpiry(): void {
    if (this.lastHeartbeatAt > 0 && Date.now() - this.lastHeartbeatAt > HEARTBEAT_TTL_MS) {
      this.disconnect('桥接已中断', `超过 25 秒未同步 · 请检查插件和端口 ${this.boundPort}`);
    }
  }

  private updateStatus(next: PlatformStatusItem, pulses: WatcherPulse[] = []): void {
    const changed =
      this.status.connected !== next.connected ||
      this.status.state !== next.state ||
      this.status.title !== next.title ||
      this.status.detail !== next.detail ||
      this.status.workEvent?.seq !== next.workEvent?.seq ||
      (this.status.activeSubagents ?? 0) !== (next.activeSubagents ?? 0) ||
      JSON.stringify(this.status.tasks) !== JSON.stringify(next.tasks);

    this.status = next;
    this.hintTarget();
    if (changed || pulses.length) {
      this.onStatusChange(this.getStatus(), pulses);
    }
  }
}
