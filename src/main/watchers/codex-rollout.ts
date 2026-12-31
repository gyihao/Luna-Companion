// SPDX-License-Identifier: MPL-2.0
import { open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { PlatformTask, WatcherPulse, WorkEvent } from '../../shared/types';

export const IDLE_LIMIT = 10 * 60_000;
const HEAD = 16 * 1024;
const CHUNK = 1024 * 1024;
const TAIL = 1024 * 1024;
const LOOKBACK = 32 * TAIL;
const PAIR_MS = 10_000;
const FAILURE_WINDOW_MS = 30_000;
const REVIEW_COOLDOWN_MS = 45_000;

interface Turn {
  id: string;
  key?: string;
  waiting?: 'approval' | 'cancelling';
  live: boolean;
  startedAt: number;
  dated: boolean;
  // Lock the immediate parent turn, not just the root. A broken edge stays
  // invalid for this child turn even if the same session starts another job.
  directParent?: string | null;
  compact?: { kind: string; time: number; key?: string };
  toolIds?: string[];
  lastFailure?: number;
  lastReview?: number;
  reviewing?: boolean;
  lastPromptAt?: number;
  lastStepAt?: number;
}

/** Only these metadata are retained between polls. The renderer gets local ids. */
export interface Cursor {
  inode: number;
  size: number;
  offset: number;
  skipLine?: boolean;
  compacted?: boolean;
  mtime: number;
  diskTime?: number;
  workspace: string;
  child: boolean;
  explicitChild: boolean;
  session?: string;
  parentSession?: string;
  parentTurn?: string;
  active?: Turn;
  ended: string[];
  result?: PlatformTask['state'];
}

type RecordHeader = {
  timestamp?: string;
  type?: string;
  payload?: {
    [key: string]: unknown;
    type?: string;
    turn_id?: string;
    status?: string;
    name?: string;
    error?: unknown;
    cancelled?: boolean;
    canceled?: boolean;
    aborted?: boolean;
    source?: unknown;
    agent_role?: unknown;
    agent_nickname?: unknown;
    cwd?: string;
  };
};

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function identifier(value: unknown) {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : undefined;
}

function metadata(first: string) {
  // session_meta may have a very large instructions field. Only inspect the
  // metadata prefix if the first line is longer than our bounded head read.
  let name: unknown;
  let child = false;
  let explicitChild = false;
  let session: string | undefined, parentSession: string | undefined, parentTurn: string | undefined;
  try {
    const record = JSON.parse(first) as RecordHeader;
    if (record.type === 'session_meta') {
      const p = record.payload;
      const source = p?.source;
      name = p?.cwd;
      session = identifier(p?.id ?? p?.thread_id);
      explicitChild = source === 'subagent' || !!object(source)?.subagent;
      child = !!(p?.agent_role || p?.agent_nickname || explicitChild);
      const sub = object(object(source)?.subagent);
      const spawn = object(sub?.thread_spawn);
      parentSession = identifier(spawn?.parent_thread_id ?? sub?.parent_thread_id ?? p?.parent_thread_id);
      parentTurn = identifier(spawn?.parent_turn_id ?? sub?.parent_turn_id ?? p?.parent_turn_id);
    }
  } catch {
    const header = first.split(/"(?:base_instructions|instructions)"\s*:/, 1)[0];
    if (/"type"\s*:\s*"session_meta"/.test(header)) {
      explicitChild = /"source"\s*:\s*(?:\{\s*)?"subagent"/.test(header);
      child = explicitChild || /"agent_(?:role|nickname)"\s*:\s*"/.test(header);
      session = identifier(/"(?:id|thread_id)"\s*:\s*"([^"\\]+)"/.exec(header)?.[1]);
      parentSession = identifier(/"parent_thread_id"\s*:\s*"([^"\\]+)"/.exec(header)?.[1]);
      parentTurn = identifier(/"parent_turn_id"\s*:\s*"([^"\\]+)"/.exec(header)?.[1]);
      const cwd = /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(header);
      if (cwd) { try { name = JSON.parse(cwd[1]); } catch { /* incomplete */ } }
    }
  }
  const workspace = typeof name === 'string' && path.basename(name);
  return { workspace: workspace || 'Codex 会话', child, explicitChild, session, parentSession, parentTurn };
}

function close(cursor: Cursor) {
  if (cursor.active?.key) cursor.ended = [...cursor.ended.slice(-31), cursor.active.key];
  cursor.active = undefined;
}

export function expire(previous: Cursor) {
  const cursor = { ...previous, result: undefined };
  close(cursor);
  return cursor;
}

function resultOf(event: string, payload: NonNullable<RecordHeader['payload']>): PlatformTask['state'] | undefined {
  if (['turn_aborted', 'task_aborted', 'task_cancelled', 'turn_cancelled'].includes(event)) return 'cancel';
  if (['error', 'task_failed', 'turn_failed'].includes(event)) return 'error';
  if (['task_timeout', 'turn_timeout', 'task_timed_out', 'turn_timed_out'].includes(event)) return 'unknown';
  if (event !== 'task_complete' && event !== 'turn_completed') return;
  const status = typeof payload.status === 'string' ? payload.status.toLowerCase() : payload.status;
  if (payload.cancelled || payload.canceled || payload.aborted ||
      status === 'aborted' || status === 'cancelled' || status === 'canceled') return 'cancel';
  if (payload.error || payload.success === false || payload.is_error === true ||
      status === 'failed' || status === 'error') return 'error';
  if (payload.timed_out === true || payload.timedOut === true || payload.timeout === true) return 'unknown';
  if (status && !['completed', 'complete', 'success', 'succeeded'].includes(status)) return 'unknown';
  return 'done';
}

type Payload = NonNullable<RecordHeader['payload']>;
export type WorkSignal = (id: string, kind: WorkEvent['kind'], start: number, at: number, payload?: Payload) => void;
const toolEnds = new Set([
  'exec_command_end', 'mcp_tool_call_end', 'patch_apply_end', 'dynamic_tool_call_end',
  'tool_call_end', 'tool_result', 'tool_error',
]);

// Never grep command output, stderr, prompts or response text. A failed tool
// is a recoverable step, even when the protocol labels that call an error.
function toolFailure(p: Payload): boolean | undefined {
  const result = object(p.result);
  const ok = object(result?.Ok);
  const output = object(p.output);
  const code = p.exit_code ?? result?.exit_code ?? output?.exit_code ?? object(output?.metadata)?.exit_code;
  const status = typeof p.status === 'string' ? p.status.toLowerCase() : '';
  if (p.cancelled || p.canceled || p.aborted || ['cancelled', 'canceled', 'aborted'].includes(status)) return;
  if (p.type === 'tool_error' || p.type === 'error' || p.error || result?.Err ||
      p.is_error === true || p.isError === true || p.success === false || ok?.isError === true ||
      result?.isError === true || output?.is_error === true || status === 'failed' || status === 'error') return true;
  if (typeof code === 'number' && Number.isInteger(code)) return code !== 0;
  if (p.success === true || p.is_error === false || p.isError === false || ok || result?.isError === false ||
      status === 'success' || status === 'succeeded') return false;
}

function toolStep(active: Turn, p: Payload, time: number, pulses: WatcherPulse[]) {
  if (!active.live) return;
  const failed = toolFailure(p);
  if (failed === undefined) return;
  // Event and response formats may both describe the same call.
  const call = identifier(p.call_id ?? p.tool_call_id);
  if (call) {
    if (active.toolIds?.includes(call)) return;
    active.toolIds = [...(active.toolIds?.slice(-31) ?? []), call];
  }
  if (!failed) {
    active.lastFailure = undefined;
    if (active.reviewing) pulses.push({ kind: 'recovered', parentId: active.id });
    active.reviewing = false;
    return;
  }
  const elapsed = time - (active.lastFailure ?? -Infinity);
  if (!call && elapsed === 0) return;
  active.lastFailure = time;
  if (!active.reviewing && elapsed >= 0 && elapsed <= FAILURE_WINDOW_MS &&
      time - (active.lastReview ?? -Infinity) >= REVIEW_COOLDOWN_MS) {
    active.lastReview = time;
    active.reviewing = true;
    pulses.push({ kind: 'tool_errors', parentId: active.id });
  }
}

function consume(
  cursor: Cursor, record: RecordHeader, liveAfter: number, nextId: () => string,
  results: PlatformTask[], pulses: WatcherPulse[], signal?: WorkSignal,
) {
  const payload = record.payload;
  if (!payload || typeof payload !== 'object') return;
  const key = typeof payload.turn_id === 'string' ? payload.turn_id : undefined;
  const event = record.type === 'event_msg' ? payload.type : undefined;
  const active = cursor.active;
  const stamp = typeof record.timestamp === 'string' ? Date.parse(record.timestamp) : NaN;
  const time = Number.isFinite(stamp) ? stamp : cursor.mtime;
  // A compaction receipt can explain an otherwise quiet status card. It
  // neither starts a user turn nor settles a turn already being observed.
  if (record.type === 'compacted' || event === 'context_compacted') {
    if (cursor.child) return;
    if (!active) { cursor.compacted = true; return; }
    if (key && active.key && key !== active.key) return;
    const kind = record.type === 'compacted' ? 'compacted' : 'context_compacted';
    const token = identifier(payload.compaction_id);
    const other = active.compact;
    if (other && other.kind !== kind && Math.abs(time - other.time) <= PAIR_MS &&
        (!token || !other.key || token === other.key)) {
      active.compact = undefined;
    } else {
      active.compact = { kind, time, key: token };
      if (active.live) pulses.push({ kind: 'compact', parentId: active.id });
    }
    return;
  }
  if (key && cursor.ended.includes(key)) return;

  // No decisions from message content, assistant text, tool output, file
  // timestamps or token counts. turn_context is a fallback for a resumed turn.
  if (event === 'task_started' || event === 'turn_started' ||
      (!cursor.child && record.type === 'turn_context' && key)) {
    cursor.compacted = false;
    if (active && (!key || !active.key || key === active.key)) {
      active.key ||= key;
      if (active.waiting !== 'cancelling') active.waiting = undefined;
      return;
    }
    if (active) {
      if (!cursor.child && active.live) results.push({ id: active.id, state: 'unknown' });
      close(cursor);
    }
    cursor.active = {
      id: nextId(), key, startedAt: time, dated: Number.isFinite(stamp),
      live: liveAfter === 0 || stamp >= liveAfter,
    };
    cursor.result = undefined;
    return;
  }

  if (!active || (key && active.key && active.key !== key)) {
    // The tail of a large thread may begin after the start marker. Remember
    // an observed end without replaying it or allowing a late context to start it.
    if (event && key && resultOf(event, payload)) cursor.ended = [...cursor.ended.slice(-31), key];
    return;
  }
  if (event === 'task_cancelling' || event === 'turn_cancelling') {
    active.waiting = 'cancelling';
    return;
  }
  // Only explicit primary-turn events count. Status never depends on text.
  // Keep just the event times to suppress repeated receipts across polls.
  const primary = cursor.session && !cursor.child && !cursor.parentSession &&
    active.live && active.dated && stamp >= active.startedAt;
  if (primary && active.waiting !== 'cancelling') {
    if (event === 'user_message' && stamp > (active.lastPromptAt ?? -Infinity)) {
      active.lastPromptAt = stamp;
      signal?.(active.id, 'prompt', active.startedAt, stamp, payload);
    // Response items can contain injected instructions or final answers. Only
    // a public progress event with an explicit phase can supply a step.
    } else if (event === 'agent_message' && payload.phase === 'commentary' &&
        stamp > (active.lastStepAt ?? -Infinity) && stamp >= (active.lastPromptAt ?? -Infinity)) {
      active.lastStepAt = stamp;
      signal?.(active.id, 'step', active.startedAt, stamp, payload);
    }
  }
  if (!cursor.child && (event === 'exec_approval_request' || event === 'apply_patch_approval_request' ||
      event === 'request_user_input' || event === 'request_permissions' ||
      (record.type === 'response_item' && payload.type === 'function_call' &&
        (payload.name === 'request_user_input' || payload.name === 'request_permissions')))) {
    if (active.waiting !== 'cancelling') active.waiting = 'approval';
    return;
  }
  const output = record.type === 'response_item' &&
    (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output');
  if (active.waiting === 'approval' && (event === 'agent_message' || event === 'user_message' || output))
    active.waiting = undefined;
  if (output || (event && toolEnds.has(event)) ||
      (event === 'error' && (payload.call_id || payload.tool_call_id))) {
    if (!cursor.child) toolStep(active, payload, time, pulses);
    return;
  }
  if (!event) return;
  const terminal = resultOf(event, payload);
  const state = terminal === 'done' && active.waiting === 'cancelling' ? 'unknown' : terminal;
  if (!state) return;
  if (cursor.child) {
    if (active.live && active.directParent && state === 'done') {
      // The watcher resolves this local edge to a still-active root *after*
      // sampling every file, including possible same-poll cancellations.
      pulses.push({ kind: 'subagent_done', parentId: active.directParent,
        workedSeconds: Math.max(0, (time - active.startedAt) / 1000) });
    }
  } else if (active.live) {
    results.push({ id: active.id, state });
    cursor.result = state;
    if (primary && (state === 'done' || state === 'cancel' || state === 'error'))
      signal?.(active.id, state, active.startedAt, stamp);
  }
  close(cursor);
}

async function bytes(fd: FileHandle, start: number, end: number) {
  const buffer = Buffer.alloc(end - start);
  const { bytesRead } = await fd.read(buffer, 0, buffer.length, start);
  return buffer.subarray(0, bytesRead);
}

/** Scan in order, including the gaps between large tool/image records. Never
 * retain a partial message between polls or parse a fragment as a new event. */
export async function readRollout(
  file: string, inode: number, size: number, mtime: number, previous: Cursor | undefined,
  liveAfter: number, nextId: () => string, signal?: WorkSignal,
) {
  const fd = await open(file, 'r');
  try {
    const results: PlatformTask[] = [];
    const pulses: WatcherPulse[] = [];
    const resume = previous && previous.inode === inode && size > previous.size;
    // Catch up unusually large bursts over successive samples without losing
    // the known turn, or ever skipping past its result in the middle.
    const end = resume ? Math.min(size, previous.offset + LOOKBACK) : size;
    const cursor: Cursor = resume ? { ...previous, active: previous.active && { ...previous.active } } : {
      inode, size, offset: 0, mtime, ended: [],
      ...metadata((await bytes(fd, 0, Math.min(HEAD, size))).toString('utf8').split('\n', 1)[0]),
    };
    cursor.size = end;
    cursor.mtime = mtime;
    // The preceding sample may have contained only part of session_meta.
    if (resume && !previous.offset && previous.size < HEAD)
      Object.assign(cursor, metadata((await bytes(fd, 0, Math.min(HEAD, size))).toString('utf8').split('\n', 1)[0]));

    async function scan(from: number, skip: boolean) {
      let partial: Buffer | undefined;
      for (let pos = from; pos < end;) {
        const chunk = await bytes(fd, pos, Math.min(end, pos + CHUNK));
        if (!chunk.length) throw new Error('Rollout changed while reading');
        let offset = 0;
        while (offset < chunk.length) {
          const nl = chunk.indexOf(10, offset);
          const limit = nl < 0 ? chunk.length : nl;
          if ((partial?.length ?? 0) + limit - offset > CHUNK) skip = true;
          if (!skip) {
            const piece = chunk.subarray(offset, limit);
            const line = partial ? Buffer.concat([partial, piece]) : piece;
            if (nl < 0 && pos + limit < size) {
              partial = line;
              break;
            }
            const prefix = line.toString('utf8', 0, 512);
            if (cursor.child ? /"type"\s*:\s*"event_msg"/.test(prefix)
              : /"type"\s*:\s*"(?:event_msg|turn_context|response_item|compacted)"/.test(prefix)) {
              let record: RecordHeader | undefined;
              try { record = JSON.parse(line.toString('utf8')); }
              catch { if (nl < 0) break; }
              if (record) consume(cursor, record, resume ? 0 : liveAfter, nextId, results, pulses, signal);
            } else if (nl < 0) break;
          }
          partial = undefined;
          skip = nl < 0;
          offset = nl < 0 ? limit : nl + 1;
          cursor.offset = pos + offset;
          cursor.skipLine = skip;
        }
        pos += chunk.length;
      }
    }
    if (resume) {
      await scan(cursor.offset, !!cursor.skipLine);
    } else {
      // Usually the newest MiB is enough. If it contains only output, look
      // further back for an explicit turn, including its possible terminal.
      const tail = Math.max(0, size - TAIL - 1);
      cursor.offset = tail;
      await scan(tail, tail > 0);
      if (tail && !cursor.active && !cursor.ended.length && !results.length) {
        const start = Math.max(0, size - LOOKBACK - 1);
        cursor.offset = start;
        await scan(start, start > 0);
      }
    }
    if (cursor.active) cursor.active.live = true;
    return { cursor, results, pulses };
  } finally {
    await fd.close();
  }
}
