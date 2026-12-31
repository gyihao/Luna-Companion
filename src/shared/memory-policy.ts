// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings } from './types';
import type { EnginePurpose } from './engines';

export const memorySources = ['chat', 'manual', 'touch', 'time', 'activity', 'work', 'workBrief', 'agyWork', 'agyBrief',
  'music', 'game', 'video', 'schedule'] as const;
export type MemorySource = typeof memorySources[number];
// Idle choices have no live title, work or schedule context.
export const choiceSources = ['chat', 'manual', 'time', 'activity'] as const;
export function mayRecallForChoice(s: LunaSettings, source: MemorySource) {
  return choiceSources.some(id => id === source) && mayShareMemory(s, source, 'remarks', 'primary') &&
    (source !== 'activity' || s.watchers.focusEnabled === true);
}
export const memoryUses = ['chat', 'remarks', 'diary', 'memory'] as const;
export interface SourcePolicy {
  perceive: boolean;
  remember: boolean;
  days: number;
  share: EnginePurpose[];
}
// Shares apply only to the current primary. The store clears them whenever
// its private identity changes. A fallback never receives this policy.
export type MemoryPolicy = Record<MemorySource, SourcePolicy>;

export function normalizeMemoryPolicy(raw?: MemoryPolicy, resetShares = false): MemoryPolicy {
  const result = {} as MemoryPolicy;
  for (const id of memorySources) {
    const item = raw?.[id];
    const valid = !!item && Number.isSafeInteger(item.days) && item.days > 0 && item.days <= 36500;
    const perceive = item?.perceive === true;
    const remember = valid && perceive && item.remember === true;
    result[id] = {
      perceive, remember, days: valid ? item.days : 30,
      share: !remember || resetShares || !Array.isArray(item?.share) ? [] :
        memoryUses.filter(use => item.share.includes(use)),
    };
  }
  return result;
}

// An upstream reader must still reject private windows and excluded content.
// These switches cannot start a watcher, enable extraction or grant live chat context.
export function memoryAccess(s: LunaSettings, source: MemorySource) {
  const policy = normalizeMemoryPolicy(s.memoryPolicy)[source];
  const w = s.watchers;
  let allowed = policy.perceive;
  if (source === 'work' || source === 'workBrief') allowed &&= w.codexEnabled === true;
  if (source === 'agyWork' || source === 'agyBrief') allowed &&= w.antigravityEnabled === true;
  if (source === 'workBrief') allowed &&= s.remarks.readCodex === true;
  if (source === 'agyBrief') allowed &&= s.remarks.readAntigravity === true;
  if (source === 'music' || source === 'video') allowed &&= s.entertainment.metadata === true;
  if (source === 'schedule') allowed &&= w.scheduleEnabled === true;
  if (source === 'music' || source === 'game' || source === 'video')
    allowed &&= s.entertainment[source].enabled === true;
  return { perceive: allowed, remember: allowed && policy.remember, days: policy.days };
}

export function mayShareMemory(s: LunaSettings, source: MemorySource, use: EnginePurpose,
                               target: 'primary' | 'fallback') {
  return target === 'primary' && (s.activeProvider === 'openai-compat' || s.activeProvider === 'gemini-api')
    && memoryAccess(s, source).remember && normalizeMemoryPolicy(s.memoryPolicy)[source].share.includes(use);
}
