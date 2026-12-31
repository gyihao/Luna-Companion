// SPDX-License-Identifier: MPL-2.0
/**
 * Luna Companion Sidecar Bridge
 *
 * Strictly uses documented Antigravity ConversationService HTTP+JSON endpoints
 * provided via ANTIGRAVITY_LS_ADDRESS and ANTIGRAVITY_CSRF_TOKEN, and forwards
 * read-only conversation run-state summaries to local Luna Companion on 127.0.0.1.
 */

import { resolveBridge, localEndpoint } from './local.mjs';

const LS_ADDRESS = (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
const CSRF_TOKEN = (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
const LIST_URL = localEndpoint(LS_ADDRESS, '/product.v1.ConversationService/ListConversations');
const POLL_MS = Math.max(1500, Number(process.env.LUNA_POLL_MS) || 3000);

async function fetchConversations() {
  if (!LIST_URL) return { issue: LS_ADDRESS ? 'invalid_host' : 'missing_host' };

  const headers = {
    'Content-Type': 'application/json',
    'Connect-Protocol-Version': '1',
  };
  if (CSRF_TOKEN) {
    headers['x-antigravity-csrf-token'] = CSRF_TOKEN;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(
      LIST_URL,
      {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify({ pageSize: 10, includeArchived: false }),
        signal: controller.signal,
      },
    );
    if (!res.ok) return { issue: 'query_failed' };
    const data = await res.json().catch(() => null);
    if (!Array.isArray(data?.conversations)) return { issue: 'invalid_response' };
    const conversations = [];
    const seen = new Set();
    for (const conv of data.conversations) {
      const id = typeof conv?.id === 'string' && conv.id.trim();
      if (!id) continue;
      if (seen.has(id)) return { issue: 'invalid_response' };
      seen.add(id);
      const state = conv?.state;
      // A sparse historical row must not hide a valid current task. A lost
      // row for a previously active turn resolves as unknown on the desktop.
      if (typeof state?.runState !== 'string' || !state.runState) continue;
      if (conv.parentConversationId != null && typeof conv.parentConversationId !== 'string') {
        return { issue: 'invalid_response' };
      }
      const parentConversationId = conv.parentConversationId?.trim() || undefined;
      conversations.push({ id, runState: state.runState, parentConversationId,
        updateTime: typeof state.updateTime === 'string' ? state.updateTime : '' });
    }
    if (data.conversations.length && !conversations.length) return { issue: 'invalid_response' };
    return { conversations };
  } catch {
    return { issue: 'query_failed' };
  } finally {
    clearTimeout(timer);
  }
}

async function pushToLuna({ url, token }, { conversations = [], issue }, timestamp) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const headers = { 'Content-Type': 'application/json', 'x-luna-bridge-token': token };
    await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify({
        conversations,
        timestamp,
        issue,
      }),
      signal: controller.signal,
    });
  } catch {
    // Luna Companion is not running; stay silent until next poll
  } finally {
    clearTimeout(timer);
  }
}

// A slow list call must not arrive after a newer result for the same turn.
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const bridge = await resolveBridge();
    if (!bridge) return;
    const timestamp = Date.now();
    const result = await fetchConversations();
    // A slow host query may span shutdown, reconfiguration or a new owner
    // taking the same port. Discard that response without sending anything.
    const current = await resolveBridge();
    if (!current || current.owner !== bridge.owner || current.url !== bridge.url || current.token !== bridge.token) return;
    await pushToLuna(bridge, result, timestamp);
  } finally {
    busy = false;
  }
}

void tick();
const interval = setInterval(() => {
  void tick();
}, POLL_MS);

process.on('SIGINT', () => {
  clearInterval(interval);
  process.exit(0);
});
process.on('SIGTERM', () => {
  clearInterval(interval);
  process.exit(0);
});
