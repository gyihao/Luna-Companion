// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { formatFocusTime, type FocusAction, type FocusPreferences, type FocusSnapshot } from '../../shared/focus-timer';

// Only this label ticks. The main process alone advances the phase.
function Countdown({ snapshot }: { snapshot: FocusSnapshot }) {
  const [, redraw] = useState(0);
  const { deadline } = snapshot;
  useEffect(() => {
    if (deadline === null) return;
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const remaining = deadline - Date.now();
      redraw(value => value + 1);
      if (remaining > 0) timer = window.setTimeout(refresh, remaining % 1000 || 1000);
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [deadline]);
  return <span className="luna-focus-time" role="timer">{formatFocusTime(snapshot)}</span>;
}

export function FocusTimerCard({ preferences, beforeStart }: { preferences: FocusPreferences; beforeStart?: () => void }) {
  const [snapshot, setSnapshot] = useState<FocusSnapshot | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  function accept(next: FocusSnapshot) {
    setSnapshot(old => old && old.revision > next.revision ? old : next);
    setError(false);
  }

  useEffect(() => {
    // A tray action may reach this window before the opening read resolves.
    let live = true;
    let received = false;
    const unsubscribe = window.luna.onFocusChanged(update => {
      received = true;
      accept(update.snapshot);
    });
    void window.luna.getFocusTimer().then(next => {
      if (live) accept(next);
    }, () => {
      if (live && !received) setError(true);
    });
    return () => { live = false; unsubscribe(); };
  }, []);

  async function control(action?: FocusAction) {
    if (pending) return;
    setPending(true);
    try {
      if (action === 'start' && snapshot) beforeStart?.();
      accept(action && snapshot
        ? await window.luna.controlFocus(action, snapshot.revision)
        : await window.luna.getFocusTimer());
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const button = (action: FocusAction, text: string) => (
    <button type="button" className="luna-mini-link-btn" data-focus-action={action}
      disabled={pending} onClick={() => void control(action)}>{text}</button>
  );
  if (error) return (
    <div className="luna-status-card-box luna-focus" role="alert">
      番茄钟同步失败
      <button type="button" className="luna-mini-link-btn" disabled={pending}
        onClick={() => void control()}>重试</button>
    </div>
  );
  if (!snapshot?.enabled) return <span className="luna-status-label">正在同步番茄钟…</span>;
  const { phase, paused } = snapshot;
  const timing = phase === 'focus' || phase === 'rest';
  const label = {
    idle: '番茄钟',
    focus: paused ? '专注暂停' : '专注中',
    ready: '可以休息了',
    rest: paused ? '休息暂停' : '休息中',
    finished: '休息结束',
  }[phase];
  return (
    <div id="luna-focus-timer" role="group" aria-label="番茄钟" data-phase={phase}
      className="luna-status-card-box luna-focus">
      <span className="luna-focus-label">
        <Timer size={14} aria-hidden="true" />
        {label}
        {timing && <Countdown snapshot={snapshot} />}
      </span>
      <div className="luna-focus-actions">
        {phase === 'idle' && button('start', '开始专注 ' + preferences.focusMinutes + ' 分钟')}
        {phase === 'finished' && button('start', '再来一轮')}
        {timing && (paused ? button('resume', '继续') : button('pause', '暂停'))}
        {timing && button('stop', '提前结束')}
        {phase === 'ready' && button('rest', '开始休息 ' + preferences.restMinutes + ' 分钟')}
        {phase === 'ready' && button('stop', '结束本轮')}
      </div>
    </div>
  );
}
