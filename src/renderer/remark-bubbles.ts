// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef } from 'react';
import type { EntertainmentSession } from '../shared/entertainment';
import { isRemarkKind, privateRemark, type BubbleKind, type RemarkPreferences, type RemarkScene } from '../shared/remarks';

export function remarkScene(kind: BubbleKind, session: EntertainmentSession): RemarkScene | undefined {
  if (kind === 'idle' || kind === 'companion') return kind;
  if (kind !== 'entertainment') return;
  if (session.signal.game) return 'game';
  if (session.manual) return session.manual;
  return session.signal.video ? 'video' : session.signal.music ? 'music' : undefined;
}

// Record only committed, visible lines. A panel covering a bubble and then
// closing again must not turn the same line into two entries.
export function useDisplayedRemark(visible: boolean, kind: BubbleKind | null, text: string,
  serial: number, online: boolean, prefs?: RemarkPreferences, scene?: RemarkScene) {
  const seen = useRef('');
  useEffect(() => {
    if (!text || !isRemarkKind(kind)) { seen.current = ''; return; }
    const key = serial + ':' + kind + ':' + text;
    if (!visible || seen.current === key || window.document?.hidden) return;
    seen.current = key;
    if (online && scene) window.luna.reportShownRemark?.(text, scene);
    if (!prefs || !(online ? prefs.saveAI : prefs.save)) return;
    if (online && kind === 'work' && !prefs.saveWorkAI) return;
    const sensitive = online && kind === 'entertainment' && (scene === 'game' ? prefs.shareGame : prefs.shareMedia);
    const input = { kind, text, online, scene, sensitive };
    if (!(sensitive || privateRemark(input)) || (online ? prefs.saveMediaAI : prefs.saveMedia))
      window.luna.recordRemark?.(input);
  }, [visible, kind, text, serial, online, prefs, scene]);
}
