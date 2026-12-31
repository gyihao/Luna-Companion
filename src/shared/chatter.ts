// SPDX-License-Identifier: MPL-2.0
import { DEFAULT_SETTINGS, type LunaSettings } from './types';

// Chromium converts timer delays to signed 32-bit milliseconds.
const maxMinutes = Math.floor(0x7fffffff / 60_000);
export const chatterMax = {
  idleChatterMinutes: maxMinutes,
  idleChatterHourlyLimit: 60,
  readingChatterMinutes: maxMinutes,
  readingChatterLimit: Number.MAX_SAFE_INTEGER,
};
type Key = keyof typeof chatterMax;
export type ChatterSettings = Pick<LunaSettings['appearance'], Key>;

export function normalizeChatter(raw: Partial<ChatterSettings> = {}): ChatterSettings {
  function count(key: Key, fallback = DEFAULT_SETTINGS.appearance[key]) {
    if (raw[key] === undefined) return fallback;
    const value = Number(raw[key]);
    return Number.isFinite(value) ? Math.max(0, Math.min(chatterMax[key], Math.round(value))) : 0;
  }
  const idleChatterMinutes = count('idleChatterMinutes');
  // A pre-limit profile may already use an interval shorter than 15 minutes.
  const implied = idleChatterMinutes ? Math.ceil(60 / idleChatterMinutes) : DEFAULT_SETTINGS.appearance.idleChatterHourlyLimit;
  return {
    idleChatterMinutes,
    idleChatterHourlyLimit: count('idleChatterHourlyLimit', implied),
    readingChatterMinutes: count('readingChatterMinutes'),
    readingChatterLimit: count('readingChatterLimit'),
  };
}
