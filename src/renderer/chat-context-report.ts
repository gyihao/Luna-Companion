// SPDX-License-Identifier: MPL-2.0
import { useEffect } from 'react';
import { chatPoses, touchNames, type ChatContextOptions } from '../shared/chat-context';
import type { Framing, MotionState, Posture } from '../shared/types';
import type { SourcePolicy } from '../shared/memory-policy';

let touching = false;
export function reportChatTouch(id: string) {
  if (touching && Object.hasOwn(touchNames, id))
    window.luna.reportChatPet?.({ kind: 'touch', id: id as keyof typeof touchNames });
}

export function useChatContextReport(options: ChatContextOptions, detached: boolean, state: MotionState,
                                     framing: Framing, posture: Posture, thread: string, available: boolean,
                                     habit?: SourcePolicy) {
  // Both consumers receive the same existing enum. Supplying chat context
  // remains a separate decision made in the main process.
  const aggregate = habit?.perceive === true && habit.remember === true;
  useEffect(() => {
    touching = available && detached && (options?.touch === true || aggregate);
    return () => { touching = false; };
  }, [detached, options?.touch, available, aggregate]);
  useEffect(() => {
    if (!available || !detached || !options?.pose || state === 'loading' || state === 'fallback') return;
    const root = document.querySelector('.luna-motion');
    if (!root) return;
    const report = () => {
      const value = root.querySelector<HTMLCanvasElement>('canvas[data-pose]')?.dataset.pose?.split('·')[0].trim();
      const pose = chatPoses.find(name => name === value);
      window.luna.reportChatPet?.({ kind: 'pose', posture: framing === 'full' ? posture : 'close', pose });
    };
    report();
    const observer = new MutationObserver(report);
    observer.observe(root, { attributes: true, attributeFilter: ['data-pose'], childList: true, subtree: true });
    return () => observer.disconnect();
  }, [detached, options, state, framing, posture, thread, available]);
}
