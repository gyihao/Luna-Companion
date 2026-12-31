// SPDX-License-Identifier: MPL-2.0
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Feather, Sparkles, X } from 'lucide-react';
import type { MoodId } from '../../shared/types';
import type { CompanionInvitation } from '../../shared/companionship';

interface SpeechBubbleProps {
  text: string;
  mood: MoodId;
  visible: boolean;
  side: 'left' | 'right';
  onDismiss: () => void;
  onOpenChat: () => void;
  onHoverChange?: (hovering: boolean) => void;
  onInteract?: () => void;
  onMeasureHeight?: (height: number) => void;
  invite?: CompanionInvitation;
  source?: 'ai' | 'local';
  bubbleKind?: 'normal' | 'schedule';
}

const MOOD_BADGE: Record<MoodId, string> = {
  idle: '露娜',
  smug: '露娜 · 得意',
  blush: '露娜 · 微恼',
  annoyed: '露娜 · 轻嗔',
  thinking: '露娜 · 思索中',
  surprised: '露娜 · 惊呼',
  sleepy: '露娜 · 犯困',
};

export function SpeechBubble({
  text,
  mood,
  visible,
  side,
  onDismiss,
  onOpenChat,
  onHoverChange,
  onInteract,
  onMeasureHeight,
  invite,
  source,
  bubbleKind,
}: SpeechBubbleProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  const checkOverflow = () => {
    const el = bodyRef.current;
    if (!el) return;
    setHasMoreBelow(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  };

  useLayoutEffect(() => {
    if (!visible || !text.trim()) return;
    const root = rootRef.current;
    if (root && onMeasureHeight) {
      const h = Math.ceil(root.getBoundingClientRect().height);
      if (h > 0) onMeasureHeight(h);
    }
    checkOverflow();
  }, [visible, text, invite, onMeasureHeight]);

  useEffect(() => {
    if (!visible || !text.trim()) return;
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const h = Math.ceil(root.getBoundingClientRect().height);
      if (h > 0) onMeasureHeight?.(h);
      checkOverflow();
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, [visible, text, onMeasureHeight]);

  if (!visible || !text.trim()) return null;
  const origin = source === 'ai' ? 'AI 吐槽' : '本地吐槽';

  return (
    <div
      ref={rootRef}
      data-interactive="true"
      className={`luna-bubble side-${side}${invite ? ' is-invitation' : ''}`}
      role="status"
      aria-live="polite"
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
    >
      <div className="luna-bubble-header">
        <span className="luna-bubble-tag">
          {source ? <span className="luna-bubble-source" data-source={source} role="img" aria-label={origin} title={origin}>
            {source === 'ai' ? <Sparkles size={11} aria-hidden /> : <Feather size={13} strokeWidth={2} aria-hidden />}
          </span> : <Sparkles size={11} aria-hidden />}
          {invite ? '樱小路露娜' : MOOD_BADGE[mood]}
        </span>
        <button
          type="button"
          className="luna-icon-btn subtle"
          onClick={onDismiss}
          title="收起气泡"
        >
          <X size={12} />
        </button>
      </div>
      <div
        ref={bodyRef}
        className="luna-bubble-body"
        onScroll={() => { checkOverflow(); onInteract?.(); }}
        onWheel={() => onInteract?.()}
        onPointerDown={(e) => { pressRef.current = { x: e.clientX, y: e.clientY }; }}
        onClick={(e) => {
          const el = bodyRef.current;
          const start = pressRef.current;
          pressRef.current = null;
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
          if (window.getSelection?.()?.toString().trim()) return;
          if (el && el.scrollHeight > el.clientHeight + 2) {
            const rect = el.getBoundingClientRect();
            if (e.clientX >= rect.right - 14) return;
          }
          onOpenChat();
        }}
        title={bubbleKind === 'schedule' ? '点击查看日程' : '点击接话回复'}
      >
        {text}
      </div>
      {hasMoreBelow && <div className="luna-bubble-scroll-hint" aria-hidden="true">向下滚动查看完整内容</div>}
      {invite && <div className="luna-invitation-actions">
        <button type="button" onClick={() => invite.respond(true)}>{invite.label}</button>
        <button type="button" onClick={() => invite.respond(false)}>稍等一下</button>
      </div>}
    </div>
  );
}
