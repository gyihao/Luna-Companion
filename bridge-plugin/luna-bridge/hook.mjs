// SPDX-License-Identifier: MPL-2.0
// Fire-and-forget only. Do not print anything, return a verdict, inspect
// transcript files, or consult ConversationService from the hook.
import { createHash } from 'node:crypto';
import { bridgeConnection } from './sidecars/luna-bridge/local.mjs';

const timestamp = Date.now();
const finish = () => process.exit(0);
process.on('uncaughtException', finish);
process.on('unhandledRejection', finish);
setTimeout(finish, 420);

function outcome(reason) {
  if (typeof reason !== 'string') return 'unknown';
  switch (reason.trim().toUpperCase().replace(/^TERMINATION_REASON_/, '')) {
    case 'SUCCESS':
    case 'SUCCEEDED':
    case 'COMPLETED': return 'done';
    case 'CANCELED':
    case 'CANCELLED':
    case 'USER_CANCELLED':
    case 'USER_CANCELED': return 'cancel';
    case 'FAILED':
    case 'ERROR': return 'error';
    default: return 'unknown';
  }
}

function summarize(data, event) {
  const key = data?.conversationId ?? data?.conversation_id;
  if (typeof key !== 'string' || !key.trim() || key.length > 256) return;
  const id = key.trim();
  if (event === 'Stop') {
    const reason = outcome(data.terminationReason ?? data.termination_reason);
    const result = data.cancelled === true || data.canceled === true ? 'cancel'
      : data.timedOut === true || data.timed_out === true ? 'unknown'
      : reason === 'done' && (data.error || data.success === false) ? 'unknown' : reason;
    return { event, id, timestamp, result };
  }
  if (event !== 'PostToolUse') return;
  const failed = Boolean(data.error) || data.success === false;
  if (!failed && !('error' in data || data.success === true || 'toolResponse' in data || 'tool_response' in data)) return;
  const callId = data.toolCallId ?? data.toolUseId ?? data.tool_use_id ?? data.tool_call_id;
  const call = typeof callId === 'string' && callId.trim()
    ? createHash('sha256').update(callId.trim()).digest('hex').slice(0, 16) : undefined;
  // Only explicit structured phase changes. No guessing from tool names,
  // paths, shell output or elapsed time.
  const input = data.toolInput ?? data.tool_input;
  const mode = data.phase ?? data.taskMode ?? ((data.toolName ?? data.tool_name) === 'task_boundary'
    ? input?.Mode ?? input?.mode : undefined);
  const phase = typeof mode === 'string' && /^(planning|execution|verification)$/i.test(mode)
    ? mode.toLowerCase() : undefined;
  return { event, id, timestamp, failed, call, phase };
}

async function send() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 256 * 1024) return;
    chunks.push(chunk);
  }
  const payload = summarize(JSON.parse(Buffer.concat(chunks).toString('utf8')), process.argv[2]);
  if (!payload) return;
  const bridge = await bridgeConnection();
  if (!bridge) return;
  await fetch(bridge.url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(320),
    headers: { 'Content-Type': 'application/json', 'x-luna-bridge-token': bridge.token },
    body: JSON.stringify(payload),
  });
}

void send().then(finish, finish);
