// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { Bell, Clock, Pin } from 'lucide-react';
import { formatFocusTime, type FocusSnapshot } from '../../shared/focus-timer';
import { getAsahiUiAssets } from '../asahi-ui';

export interface MiniTimerWidgetProps {
  side: 'left' | 'right';
  focus?: FocusSnapshot;
  scheduleDue: boolean;
  onOpenStatus: () => void;
  onOpenSchedule: () => void;
  onDetach?: (capsule: DOMRect) => void;
}

export function MiniTimerWidget({
  side,
  focus,
  scheduleDue,
  onOpenStatus,
  onOpenSchedule,
  onDetach,
}: MiniTimerWidgetProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!focus || focus.paused || focus.deadline === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [focus?.paused, focus?.deadline, focus?.revision]);

  const asahiFull = getAsahiUiAssets().full;
  const phaseLabel = !focus
    ? ''
    : focus.paused
      ? '已暂停'
      : focus.phase === 'focus'
        ? '专注中'
        : '休息中';

  return (
    <div
      data-interactive="true"
      className={`luna-mini-timer side-${side}`}
      role="status"
      aria-live="polite"
    >
      {asahiFull && (
        <img
          src={asahiFull}
          alt=""
          aria-hidden="true"
          className="luna-mini-timer-asahi"
          draggable={false}
        />
      )}
      <div className="luna-mini-timer-capsule">
        {focus && (
          <button
            type="button"
            className="luna-mini-timer-btn"
            onClick={onOpenStatus}
            title="点击打开状态面板查看番茄钟"
          >
            <Clock size={12} aria-hidden="true" />
            <span className="luna-mini-timer-phase">{phaseLabel}</span>
            <span className="luna-mini-timer-clock">{formatFocusTime(focus, now)}</span>
          </button>
        )}
        {scheduleDue && (
          <button
            type="button"
            className="luna-mini-timer-btn is-schedule"
            onClick={onOpenSchedule}
            title="点击查看今日日程"
          >
            <Bell size={12} aria-hidden="true" />
            <span>日程到点</span>
          </button>
        )}
        {focus && onDetach && (
          <button
            type="button"
            className="luna-mini-timer-btn"
            onClick={event => {
              const timer = event.currentTarget.closest('.luna-mini-timer');
              if (timer) onDetach(timer.getBoundingClientRect());
            }}
            title="独立拖出到桌面"
            aria-label="独立拖出番茄钟"
          >
            <Pin size={11} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
