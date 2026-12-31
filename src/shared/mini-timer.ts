// SPDX-License-Identifier: MPL-2.0
import type { FocusSnapshot } from './focus-timer';
import type { WindowBoundsInfo } from './types';

export const FLOATING_TIMER_WIDTH = 260;
export const FLOATING_TIMER_HEIGHT = 64;

export function runningTimer(focus?: FocusSnapshot) {
  return focus?.enabled && (focus.phase === 'focus' || focus.phase === 'rest') ? focus : undefined;
}

// The measured capsule can be above the head or beside it. Use the actual
// CSS viewport to convert its centre to window DIPs, including browser zoom.
export function detachPosition(bounds: WindowBoundsInfo, viewport: readonly number[],
  capsule: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) {
  const centerX = (capsule.left + capsule.width / 2) * bounds.width / viewport[0];
  const centerY = (capsule.top + capsule.height / 2) * bounds.height / viewport[1];
  return {
    x: Math.round(bounds.x + centerX - FLOATING_TIMER_WIDTH / 2),
    y: Math.round(bounds.y + centerY - FLOATING_TIMER_HEIGHT / 2),
  };
}
