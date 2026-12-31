// SPDX-License-Identifier: MPL-2.0
import type { ChatSnapshot, LunaSettings, PanelBootstrap, PanelKind } from '../shared/types';
import type { PanelManager } from './panels';
import type { LunaStore } from './store';

// The detached pet only matches live events to a thread; it never displays the transcript.
export function petThread(threadId: string): ChatSnapshot {
  return { threadId, messages: [], hasArchive: false };
}

type PanelFields<K extends PanelKind> = Omit<Extract<PanelBootstrap, { panel: K }>,
  'panel' | 'open' | 'settings'>;

export function panelBootstrap(kind: PanelKind, open: boolean, settings: LunaSettings, read: {
  chat(): PanelFields<'chat'>;
  status(): PanelFields<'status'>;
  settings?(): PanelFields<'settings'>;
}): PanelBootstrap {
  if (kind === 'chat') return { panel: kind, open, settings, ...read.chat() };
  if (kind === 'settings') return { panel: kind, open, settings, ...(read.settings?.() ?? {}) };
  return { panel: kind, open, settings, ...read.status() };
}

// A profile switch and an explicit clear both replace the live thread. Notify
// the pet before the composer can start sending messages for the new id.
export function publishPanelSettings(
  sendPet: (channel: string, payload: unknown) => void,
  panels: Pick<PanelManager, 'broadcast'> | null,
  settings: LunaSettings,
  thread?: ChatSnapshot,
  chatReadable = true,
) {
  const channel = 'luna:settings-changed';
  sendPet(channel, thread ? { settings, thread: petThread(thread.threadId) } : { settings });
  const chatThread = thread && !chatReadable ? petThread('') : thread;
  panels?.broadcast(channel, chatThread ? { settings, thread: chatThread } : { settings }, ['chat']);
  panels?.broadcast(channel, { settings }, ['settings', 'status']);
}

// Clear only after the store has accepted the original thread id and saved
// the replacement. The invoking composer adopts the returned empty thread.
export function clearPanelHistory(
  store: Pick<LunaStore, 'clearHistory' | 'getPublicSettings'>,
  threadId: string,
  resetChat: () => void,
  sendPet: (channel: string, payload: unknown) => void,
) {
  const thread = store.clearHistory(threadId);
  resetChat();
  sendPet('luna:settings-changed', { settings: store.getPublicSettings(), thread: petThread(thread.threadId) });
  return thread;
}
