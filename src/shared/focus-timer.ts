// SPDX-License-Identifier: MPL-2.0
export type FocusAction = 'start' | 'pause' | 'resume' | 'stop' | 'rest';
export type FocusPhase = 'idle' | 'focus' | 'ready' | 'rest' | 'finished';
export type FocusCue = 'start' | 'focusEnd' | 'restEnd';
export type FocusPreferences = { focusEnabled: boolean; focusMinutes: number; restMinutes: number };
export type FocusSnapshot = {
  revision: number;
  enabled: boolean;
  phase: FocusPhase;
  paused: boolean;
  remainingMs: number;
  deadline: number | null;
};
// Only a live transition may carry a cue. Never restore a gesture or bubble.
export type FocusUpdate = { snapshot: FocusSnapshot; cue?: FocusCue; issuedAt: number };
export type FocusGesture = { cue: FocusCue | 'schedule'; show: () => void; end: (interrupted: boolean) => void };

// Pausing preserves the phase but releases companionship immediately.
export function isFocusing(snapshot: FocusSnapshot): boolean {
  return snapshot.enabled && snapshot.phase === 'focus' && !snapshot.paused;
}

export function normalizeFocusPreferences(value?: Partial<FocusPreferences>): FocusPreferences {
  const minutes = (n: unknown, fallback: number) =>
    typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 180 ? n : fallback;
  return {
    focusEnabled: value?.focusEnabled === true,
    focusMinutes: minutes(value?.focusMinutes, 25),
    restMinutes: minutes(value?.restMinutes, 5),
  };
}

export function formatFocusTime(snapshot: FocusSnapshot, now = Date.now()): string {
  const ms = snapshot.deadline === null ? snapshot.remainingMs : snapshot.deadline - now;
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}
