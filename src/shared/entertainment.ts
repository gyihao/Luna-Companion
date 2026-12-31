// SPDX-License-Identifier: MPL-2.0
import type { EntertainmentSettings } from '../motion/entertainment';
import type { PersonaTone } from './types';
import { normalizePrivateApps, normalizeQuietApps } from './quiet-apps';

export type GameEntry = { exe: string; name: string };
export type GameChoiceSource = 'recent' | 'running' | 'steam';
export type EntertainmentPreferences = EntertainmentSettings & {
  games: GameEntry[];
  metadata: boolean;
  aimpEnabled: boolean;
  biliEnabled: boolean;
};
export type EntertainmentSignal = {
  music: boolean;
  video: boolean;
  game: boolean;
  gameName?: string;
  metadata?: { scene: 'music' | 'video'; title?: string; artist?: string };
};
export type ManualScene = 'music' | 'video';
export type EntertainmentSession = { signal: EntertainmentSignal; manual?: ManualScene };
export type EntertainmentContext = EntertainmentSession & {
  settings: EntertainmentPreferences;
  lineDuration?: number;
  busy: boolean;
  muted: boolean;
  ownBubble: boolean;
  inward: 1 | -1;
  userTitle: string;
  tone?: PersonaTone;
};

export const sceneNames = { music: '听歌', video: '看视频', game: '陪玩游戏' } as const;
export const intervals = { expressionSeconds: '神态', actionSeconds: '动作', lineSeconds: '台词' } as const;
export const sceneKeys = ['music', 'video', 'game'] as const;
export const rateKeys = ['expressionSeconds', 'actionSeconds', 'lineSeconds'] as const;
export const maxInterval = 86400;

export const defaultEntertainment: EntertainmentPreferences = {
  music: { enabled: false, expressionSeconds: 90, actionSeconds: 240, lineSeconds: 900 },
  video: { enabled: false, expressionSeconds: 120, actionSeconds: 300, lineSeconds: 1200 },
  game: { enabled: false, expressionSeconds: 150, actionSeconds: 420, lineSeconds: 1500 },
  headphones: 'auto', noteSeconds: 45, hourlyLines: 3, games: [], metadata: false, aimpEnabled: false, biliEnabled: false,
};

function gameEntries(value: unknown): GameEntry[] | undefined {
  if (!Array.isArray(value) || value.length > 64) return;
  const names = normalizePrivateApps(value.map(entry => entry?.exe));
  if (!names || value.some(entry => typeof entry?.name !== 'string' || entry.name.length > 40 ||
    /[\p{C}\p{Zl}\p{Zp}]/u.test(entry.name))) return;
  return names.map((exe, i) => ({ exe, name: value[i].name.trim() }));
}

export function entertainmentError(value: EntertainmentPreferences): string | undefined {
  if (!gameEntries(value.games)) return '请填写不重复的 .exe 文件名，游戏名最多 40 字';
  for (const key of sceneKeys) for (const rate of rateKeys) {
    const v = value[key][rate];
    if (!Number.isSafeInteger(v) || v < 0 || v > maxInterval)
      return sceneNames[key] + '的' + intervals[rate] + '间隔请填 0 至 86400 的整数';
  }
  if (!Number.isSafeInteger(value.noteSeconds) || value.noteSeconds < 0 || value.noteSeconds > maxInterval)
    return '音符间隔请填 0 至 86400 的整数';
  if (!Number.isSafeInteger(value.hourlyLines) || value.hourlyLines < -1 || value.hourlyLines > 3600)
    return '每小时台词上限请填 0 至 3600 的整数，或选择不限次数';
}

// Check the raw exclusion lists before the store repairs legacy settings.
// A damaged list must never silently expand the full-screen exception.
export function normalizeEntertainment(value?: Partial<EntertainmentPreferences>,
  watchers?: { privateApps?: unknown; appQuietEnabled?: boolean; quietApps?: unknown }): EntertainmentPreferences {
  const result = structuredClone(defaultEntertainment);
  if (!value) return result;
  for (const key of sceneKeys) {
    const entry = value[key];
    result[key].enabled = entry?.enabled === true;
    if (!entry) continue;
    for (const rate of rateKeys) {
      const v = entry[rate];
      if (Number.isSafeInteger(v) && v >= 0 && v <= maxInterval) result[key][rate] = v;
    }
  }
  const games = gameEntries(value.games);
  const quiet = watchers?.quietApps;
  const validLists = !!normalizePrivateApps(watchers?.privateApps) &&
    (!watchers?.appQuietEnabled || (Array.isArray(quiet) && normalizeQuietApps(quiet).length === quiet.length));
  if (!games || !validLists) result.game.enabled = false;
  result.games = games ?? [];
  result.metadata = value.metadata === true;
  result.aimpEnabled = value.aimpEnabled === true && validLists;
  result.biliEnabled = value.biliEnabled === true && validLists;
  if (value.headphones === 'always' || value.headphones === 'off') result.headphones = value.headphones;
  for (const key of ['noteSeconds', 'hourlyLines'] as const) {
    const v = value[key];
    if (typeof v === 'number' && Number.isSafeInteger(v) && (key === 'hourlyLines' ? v >= -1 && v <= 3600 : v >= 0 && v <= maxInterval))
      result[key] = v;
  }
  return result;
}
