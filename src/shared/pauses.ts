// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings } from './types';

export const sharingPaused = (s: LunaSettings) => !!(s.guide?.temporary || s.guide?.pauseShare);
export const writingPaused = (s: LunaSettings) => !!(s.guide?.temporary || s.guide?.pauseMemory);
export const backgroundPaused = (s: LunaSettings) => !!s.guide?.pauseAI || sharingPaused(s);

// Only changes to effective restrictions invalidate the in-flight work.
export function restrictions(s: LunaSettings) {
  return [s.guide?.pauseAI, s.guide?.pauseShare, s.guide?.pauseMemory, s.guide?.temporary].map(Boolean).join('/');
}
