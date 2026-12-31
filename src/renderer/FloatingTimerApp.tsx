// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { Clock, PinOff } from 'lucide-react';
import { formatFocusTime, type FocusSnapshot } from '../shared/focus-timer';
import { defaultManor } from '../shared/manor';
import { runningTimer } from '../shared/mini-timer';
import { useManor } from './components/Manor';
import { getAsahiUiAssets } from './asahi-ui';

export function FloatingTimerApp() {
  const [focus, setFocus] = useState<FocusSnapshot | undefined>();
  const [theme, setTheme] = useState(defaultManor.theme);
  const manor = useManor({ ...defaultManor, theme });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true, updated = false;
    const apply = (next: FocusSnapshot) => {
      if (active) setFocus(prev => !prev || next.revision > prev.revision ? next : prev);
    };
    const offFocus = window.luna.onFocusChanged?.(u => apply(u.snapshot));
    const offTheme = window.luna.onTimerTheme?.(next => {
      updated = true;
      setTheme(next);
    });
    void window.luna.getFocusTimer?.().then(apply).catch(() => {});
    void window.luna.getTimerTheme?.().then(next => {
      if (active && !updated) setTheme(next);
    }).catch(() => {});
    return () => {
      active = false;
      offFocus?.();
      offTheme?.();
    };
  }, []);

  const focusRunning = !!runningTimer(focus);
  useEffect(() => {
    if (!focusRunning || !focus || focus.paused || focus.deadline === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [focusRunning, focus?.paused, focus?.deadline, focus?.revision]);

  const asahiFull = getAsahiUiAssets().full;
  const phaseLabel = !focus ? '' : focus.paused ? '已暂停' : focus.phase === 'focus' ? '专注中' : '休息中';

  return (
    <div className="luna-floating-timer-root" role="status" aria-live="polite" {...manor}>
      {asahiFull && (
        <img src={asahiFull} alt="" aria-hidden="true" className="luna-mini-timer-asahi" draggable={false} />
      )}
      <div className="luna-mini-timer-capsule">
        {focusRunning && focus ? (
          <button type="button" className="luna-mini-timer-btn" onClick={() => window.luna.openPanel('status')} title="打开状态面板">
            <Clock size={12} aria-hidden="true" />
            <span className="luna-mini-timer-phase">{phaseLabel}</span>
            <span className="luna-mini-timer-clock">{formatFocusTime(focus, now)}</span>
          </button>
        ) : (
          <span className="luna-mini-timer-btn">番茄钟</span>
        )}
        <button
          type="button"
          className="luna-mini-timer-btn"
          onClick={() => void window.luna.setTimerPinned?.(null).catch(() => {})}
          title="恢复跟随露娜"
          aria-label="恢复跟随露娜"
        >
          <PinOff size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
