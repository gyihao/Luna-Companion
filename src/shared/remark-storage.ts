// SPDX-License-Identifier: MPL-2.0
import type { RemarkScene } from './remarks';

export type RemarkScope = 'ai' | 'local';
export const remarkTabs = { ai: 'AI 吐槽', local: '本地吐槽' } as const;
export const remarkTopics: Record<RemarkScene, string> = {
  idle: '闲聊', companion: '陪伴', music: '听歌', video: '观影', game: '游戏', work: '工作',
};

export interface StoragePreferences {
  // Keep the original keys for local lines so existing settings remain valid.
  save: boolean;
  limit: number;
  days: number;
  saveMedia: boolean;
  saveAI: boolean;
  limitAI: number;
  daysAI: number;
  saveMediaAI: boolean;
  saveWorkAI: boolean;
}

export const defaultStorage: StoragePreferences = {
  save: false, limit: 100, days: 7, saveMedia: false,
  saveAI: true, limitAI: 100, daysAI: 7, saveMediaAI: false, saveWorkAI: false,
};

export function normalizeStorage(value?: Partial<StoragePreferences>): StoragePreferences {
  if (!value) return { ...defaultStorage };
  const count = (n: unknown, max: number, fallback: number) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= max ? n : fallback;
  const limit = count(value.limit, 1000, defaultStorage.limit);
  const days = count(value.days, 365, defaultStorage.days);
  // The pre-split switch covered both. Inherit its opt-out and retention
  // period, never expand a previous media permission to AI-generated details.
  return {
    save: value.save === true, limit, days, saveMedia: value.saveMedia === true,
    saveAI: value.saveAI === undefined
      ? (value.save === undefined ? defaultStorage.saveAI : value.save === true)
      : value.saveAI === true,
    limitAI: count(value.limitAI, 1000, limit),
    daysAI: count(value.daysAI, 365, days),
    saveMediaAI: value.saveMediaAI === true,
    saveWorkAI: value.saveWorkAI === true,
  };
}
