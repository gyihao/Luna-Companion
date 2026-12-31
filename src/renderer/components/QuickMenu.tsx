// SPDX-License-Identifier: MPL-2.0
import { useLayoutEffect, useRef, useState } from 'react';
import { furnitureNames, moments } from '../../shared/furniture';
import { flushSync } from 'react-dom';
import {
  BookOpen, CalendarDays, ChevronLeft, ChevronRight, Clapperboard, Headphones, History, MessageCircle, MessagesSquare,
  EyeOff, Gauge, MoonStar, Pin, PinOff, Settings, Smile, Timer, X,
} from 'lucide-react';
import type { ManualScene } from '../../shared/entertainment';
import { defaultBudget, resolveLedgerMood, type ApiBudget, type ApiUsage } from '../../shared/api-budget';
import { quickUsage } from '../../shared/quick-usage';
import { headsetModes, performances, smallActions } from '../../shared/pet-actions';
import type { Framing, LunaSettings, PanelSide, PetShortcut, Posture, WindowBoundsInfo } from '../../shared/types';
import { getAsahiLedgerAssets } from '../asahi-ui';
import { FocusTimerCard } from './FocusTimerCard';

export interface MenuAnchor { x: number; y: number; busy: () => boolean }

const positions = { close: '近景', stand: '站姿', sit: '坐姿', cross: '交叠腿' } as const;
const titles = {
  home: '樱屋敷', gestures: '神情与互动', entertainment: '娱乐陪伴', focus: '番茄钟', schedule: '轻量日程',
};
type Page = keyof typeof titles;
const keys = <T extends object>(map: T) => Object.keys(map) as (keyof T)[];

// The transparent host can extend beyond a monitor when Luna peeks.
// Prefer the empty column beside her and clamp to the visible work area.
function place(menu: HTMLElement, anchor: MenuAnchor | undefined, side: PanelSide, bounds?: WindowBoundsInfo) {
  const gap = 12;
  const left = gap + Math.max(0, bounds ? bounds.workArea.x - bounds.x : 0);
  let top = gap + Math.max(0, bounds ? bounds.workArea.y - bounds.y : 0);
  const right = Math.min(innerWidth, bounds ? bounds.workArea.x + bounds.workArea.width - bounds.x : innerWidth) - gap;
  const bottom = Math.min(innerHeight, bounds ? bounds.workArea.y + bounds.workArea.height - bounds.y : innerHeight) - gap;
  const actor = document.querySelector('.luna-avatar-wrapper')?.getBoundingClientRect();
  // Keep a side bubble clear without shifting the buttons every time Luna speaks.
  if ((!anchor || menu.dataset.page === 'gestures') && actor &&
      document.querySelector('.luna-anchor-column[data-bubble="side"]')) {
    top = Math.max(top, Math.min(actor.top + 150, bottom - 200));
  }
  menu.style.maxWidth = Math.max(1, right - left) + 'px';
  menu.style.maxHeight = Math.max(1, bottom - top) + 'px';
  const edge = side === 'left' ? Math.min(anchor?.x ?? right, actor?.left ?? right)
    : Math.max(anchor?.x ?? left, actor?.right ?? left);
  const margin = anchor ? gap : 32;
  const x = side === 'left' ? edge - menu.offsetWidth - margin : edge + margin;
  const y = anchor ? anchor.y - 48 : (top + bottom - menu.offsetHeight) / 2;
  menu.style.left = Math.round(Math.max(left, Math.min(x, right - menu.offsetWidth))) + 'px';
  menu.style.top = Math.round(Math.max(top, Math.min(y, bottom - menu.offsetHeight))) + 'px';
}

function clampMenuPos(menu: HTMLElement, x: number, y: number, bounds?: WindowBoundsInfo) {
  const gap = 12;
  const left = gap + Math.max(0, bounds ? bounds.workArea.x - bounds.x : 0);
  const top = gap + Math.max(0, bounds ? bounds.workArea.y - bounds.y : 0);
  const right = Math.min(innerWidth, bounds ? bounds.workArea.x + bounds.workArea.width - bounds.x : innerWidth) - gap;
  const bottom = Math.min(innerHeight, bounds ? bounds.workArea.y + bounds.workArea.height - bounds.y : innerHeight) - gap;
  return {
    left: Math.round(Math.max(left, Math.min(x, right - menu.offsetWidth))),
    top: Math.round(Math.max(top, Math.min(y, bottom - menu.offsetHeight))),
  };
}

// place() can constrain the observed element's own height. Commit the
// correction in the next frame, outside Chromium's resize delivery loop.
function observePanel(panel: HTMLElement, adjust: () => void) {
  let frame: number | undefined;
  const observer = new ResizeObserver(() => {
    if (frame === undefined) frame = requestAnimationFrame(() => {
      frame = undefined;
      adjust();
    });
  });
  observer.observe(panel);
  return () => {
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}

export function UsagePopup({ usage, budget = defaultBudget, side, pinned = false, onTogglePin, onHoverChange, onOpenHistory, close }: {
  usage: ApiUsage | null;
  budget: ApiBudget;
  side: PanelSide;
  pinned?: boolean;
  onTogglePin?: () => void;
  onHoverChange?: (hovering: boolean) => void;
  onOpenHistory?: () => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current!;
    let bounds: WindowBoundsInfo | undefined;
    const adjust = () => place(panel, undefined, side, bounds);
    adjust();
    const stopObserving = observePanel(panel, adjust);
    window.addEventListener('resize', adjust);
    void window.luna.getWindowBounds().then(value => {
      if (panel === ref.current) { bounds = value; adjust(); }
    }).catch(() => {});
    return () => { stopObserving(); window.removeEventListener('resize', adjust); };
  }, [side]);
  const report = usage && quickUsage(usage, budget);
  const mood = resolveLedgerMood(usage, budget);
  const ledgerArt = getAsahiLedgerAssets()[mood];
  return <div ref={ref} className="luna-usage-shell">
    <aside className="luna-usage-popup" role="status" data-interactive="true" aria-label="今日 API 用量"
      onMouseEnter={() => onHoverChange?.(true)} onMouseLeave={() => onHoverChange?.(false)}>
      {ledgerArt && <img className="luna-ledger-peek" src={ledgerArt} alt="" aria-hidden="true" data-mood={mood} />}
      <header>
        <Gauge size={20} /><strong>今日 API 用量</strong><i aria-hidden />
        {onTogglePin && <button type="button" className="luna-usage-pin" aria-pressed={pinned}
          aria-label={pinned ? '取消常驻' : '固定用量卡'} title={pinned ? '取消常驻（恢复自动收起）' : '固定在桌面'}
          onClick={onTogglePin}>{pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>}
        <button type="button" aria-label="收起用量" onClick={close}><X size={16} /></button>
      </header>
      {report && usage ? <section className="luna-quick-usage">
        {usage.writeError && <p>账本保存异常，统计可能不完整。请检查目录是否可写。</p>}
        <div>{usage.date}<span>已用 / 上限</span></div>
        {report.rows.map(([key, value]) => <div key={key}>{key}<strong>{value}</strong></div>)}
        {report.details.map(text => <p key={text}>{text}</p>)}
      </section> : <p>暂时无法读取今日统计。</p>}
      {onOpenHistory && <footer className="luna-usage-footer">
        <button type="button" onClick={onOpenHistory}><History size={15} />查看完整历史账本</button>
      </footer>}
    </aside>
  </div>;
}

export function QuickMenu({ anchor, side, framing, posture, manual, settings, journalUnread, close, select, onGesturesChange }: {
  anchor: MenuAnchor;
  side: PanelSide;
  framing: Framing;
  posture: Posture;
  manual?: ManualScene;
  settings: LunaSettings;
  journalUnread?: boolean;
  close: () => void;
  select: (action?: PetShortcut, keepOpen?: boolean) => void;
  onGesturesChange?: (open: boolean) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [page, setPage] = useState<Page>('home');
  const dragPosRef = useRef<{ left: number; top: number } | null>(null);
  const boundsRef = useRef<WindowBoundsInfo | undefined>(undefined);
  const draggingRef = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const busy = anchor.busy();
  const { watchers, remarks, activeProvider } = settings;
  const headphones = settings.entertainment?.headphones ?? 'auto';
  const lines = settings.appearance.motionLines !== false;
  const asahiMode = settings.appearance.asahiMode === 'off' || settings.appearance.asahiEnabled === false ? 'off' : 'smart';
  const offline = activeProvider === 'offline';
  const online = !offline && !!remarks?.online;
  useLayoutEffect(() => {
    if (page !== 'gestures') return;
    onGesturesChange?.(true);
    return () => onGesturesChange?.(false);
  }, [page, onGesturesChange]);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const listeners = new AbortController();
    const { signal } = listeners;
    const adjust = () => {
      if (dragPosRef.current) {
        const clamped = clampMenuPos(panel, dragPosRef.current.left, dragPosRef.current.top, boundsRef.current);
        dragPosRef.current = clamped;
        panel.style.left = clamped.left + 'px';
        panel.style.top = clamped.top + 'px';
      } else {
        place(panel, anchor, side, boundsRef.current);
      }
    };
    adjust();
    // The timer card can grow when its snapshot arrives near a screen edge.
    const stopObserving = observePanel(panel, adjust);
    void window.luna.getWindowBounds().then(value => {
      if (!signal.aborted) { boundsRef.current = value; adjust(); }
    }).catch(() => {});
    const buttons = () => Array.from(panel.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[];
    panel.focus({ preventScroll: true });
    panel.scrollTop = 0;
    window.addEventListener('pointerdown', e => {
      if (!panel.contains(e.target as Node)) {
        e.stopPropagation();
        e.preventDefault();
        close();
      }
    }, { capture: true, signal });
    window.addEventListener('blur', close, { signal });
    window.addEventListener('resize', close, { signal });
    document.addEventListener('visibilitychange', close, { signal });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { page === 'home' ? close() : setPage('home'); return; }
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const items = buttons(), index = items.findIndex(button => button === document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
        : index + (e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1);
      items[(next + items.length) % items.length].focus();
    }, { signal });
    return () => { listeners.abort(); stopObserving(); };
  }, [anchor, side, close, page]);
  const startHeaderDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const panel = ref.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    draggingRef.current = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const moveHeaderDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = draggingRef.current;
    const panel = ref.current;
    if (!drag || drag.id !== e.pointerId || !panel) return;
    const clamped = clampMenuPos(panel, e.clientX - drag.dx, e.clientY - drag.dy, boundsRef.current);
    dragPosRef.current = clamped;
    panel.style.left = clamped.left + 'px';
    panel.style.top = clamped.top + 'px';
  };
  const endHeaderDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (draggingRef.current?.id === e.pointerId) {
      draggingRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return <aside ref={ref} className="luna-quick-menu" data-interactive="true" aria-label="樱屋敷快捷菜单"
    data-page={page} tabIndex={-1} onContextMenu={event => {
      event.preventDefault();
      if (event.shiftKey) select();
      else setPage('home');
    }}>
    <header onPointerDown={startHeaderDrag} onPointerMove={moveHeaderDrag}
      onPointerUp={endHeaderDrag} onPointerCancel={endHeaderDrag}>
      {page === 'home' ? <MoonStar size={21} /> :
        <button type="button" aria-label="返回快捷菜单" onClick={() => setPage('home')}><ChevronLeft /></button>}
      <strong>{titles[page]}</strong><i aria-hidden />
      <button type="button" aria-label="关闭快捷菜单" onClick={close}><X size={16} /></button>
    </header>
    {page === 'home' && <>
      <div className="luna-quick-grid">
        <button type="button" data-action="chat" onClick={() => select('chat')}><MessagesSquare />聊天</button>
        <button type="button" data-action="talk" disabled={!lines} onClick={() => select('talk')}
          title={!lines ? '请先开启主动说话' : online ? '优先 AI 吐槽，可能消耗额度。失败时说本地台词。' : 'AI 吐槽未开启，使用本地台词。'}>
          <MessageCircle />说句话{lines && online && <small>AI</small>}
        </button>
        <button type="button" data-action="gestures" onClick={() => setPage('gestures')}><Smile />神情与互动<ChevronRight /></button>
        <button type="button" data-action="journal" onClick={() => select('journal')}>
          <BookOpen />露娜的手账{journalUnread && <span className="luna-unread-dot" />}
        </button>
      </div>
      <div className="luna-quick-poses" role="group" aria-label="切换姿势">
        {keys(positions).map(key =>
          <button type="button" key={key} aria-pressed={key === (framing === 'full' ? posture : 'close')}
            onClick={() => select(key)}>{positions[key]}</button>)}
      </div>
      <div className="luna-quick-asahi" role="group" aria-label="小朝日模式">
        <span>小朝日</span>
        <button type="button" data-action="asahi:smart" aria-pressed={asahiMode === 'smart'}
          onClick={() => select('asahi:smart', true)}>智能</button>
        <button type="button" data-action="asahi:off" aria-pressed={asahiMode === 'off'}
          onClick={() => select('asahi:off', true)}>关闭</button>
      </div>
      <div className="luna-quick-grid">
        <button type="button" data-action="focus" onClick={() => setPage('focus')}><Timer />番茄钟<ChevronRight /></button>
        <button type="button" data-action="schedule" onClick={() => watchers.scheduleEnabled ? select('schedule') : setPage('schedule')}>
          <CalendarDays />轻量日程<ChevronRight />
        </button>
        <button type="button" data-action="usage" onClick={() => select('usage')}
          title="查看本机今日用量，约 5 秒后自动收起"><Gauge />API 用量</button>
        <button type="button" data-action="hide-hour" onClick={() => select('hide-hour')}
          title="一小时后自动回来，也可从托盘提前唤回"><EyeOff />隐藏 1 小时</button>
      </div>
      <div className="luna-quick-grid luna-quick-switches">
        <button type="button" data-action="toggle-lines" role="switch" aria-checked={lines}
          title="主动说话总开关，同时控制本地台词与 AI 吐槽" onClick={() => select('toggle-lines')}>
          主动说话<span>{lines ? '开' : '关'}</span>
        </button>
        <button type="button" data-action="toggle-ai" role="switch" disabled={offline} aria-checked={online}
          title={offline ? '请先在偏好设置里切换到在线引擎' : '开启后使用当前引擎与已选分享范围，可能消耗额度。关闭会保留设置。'}
          onClick={() => select('toggle-ai')}>
          AI 吐槽<span>{offline ? '离线' : online ? lines ? '开' : '暂停' : '关'}</span>
        </button>
        <button type="button" data-action="toggle-quiet" role="switch" aria-checked={watchers.quietMode}
          title="开启后暂时免打扰，露娜安静陪伴" onClick={() => select('toggle-quiet', true)}>
          安静陪伴<span>{watchers.quietMode ? '开' : '关'}</span>
        </button>
      </div>
      <footer className="luna-quick-grid">
        <button type="button" data-action="entertainment" onClick={() => setPage('entertainment')}><Headphones />娱乐陪伴<ChevronRight /></button>
        <button type="button" onClick={() => select('settings')}><Settings />偏好设置</button>
      </footer>
    </>}
    {page === 'gestures' && <>
      {framing === 'full' && <div className="luna-quick-trio" role="group" aria-label="座位与生活">
        {Object.entries({ ...furnitureNames, ...moments }).map(([id, label]) =>
          <button key={id} type="button" data-action={'life:' + id} disabled={busy}
            aria-pressed={Object.hasOwn(furnitureNames, id) ? !!(settings.furniture?.enabled && settings.furniture.mode === id) : undefined}
            onClick={() => select(('life:' + id) as PetShortcut)}>{label}</button>)}
      </div>}
      <div className="luna-quick-trio" role="group" aria-label="完整动作">
        {keys(performances).map((key, i) =>
          <button key={key} type="button" data-action={'reaction:' + key} onClick={() => select(`reaction:${key}`, true)}>
            <small>0{i + 1}</small>{performances[key]}
          </button>)}
      </div>
      <div className="luna-quick-trio" role="group" aria-label="轻神态与舒展">
        {keys(smallActions).map(key =>
          <button type="button" key={key} disabled={busy && (key === 'sleepy' || key === 'stretch')}
            data-action={key} onClick={() => select(key, true)}>{smallActions[key]}</button>)}
        <button type="button" data-action="tea" disabled={busy}
          title={busy ? '等露娜腾出手再喝茶' : undefined}
          onClick={() => select('tea', true)}>红茶小歇</button>
      </div>
    </>}
    {page === 'entertainment' && <>
      <div className="luna-quick-grid">
        <button type="button" data-action="music" aria-pressed={manual === 'music'}
          onClick={() => select(manual === 'music' ? 'auto' : 'music')}>
          <Headphones />{manual === 'music' ? '结束手选' : '一起听歌'}
        </button>
        <button type="button" data-action="video" aria-pressed={manual === 'video'}
          onClick={() => select(manual === 'video' ? 'auto' : 'video')}>
          <Clapperboard />{manual === 'video' ? '结束手选' : '一起看视频'}
        </button>
      </div>
      <div className="luna-quick-caption">猫耳耳机</div>
      <div className="luna-quick-trio" role="group" aria-label="猫耳耳机">
        {keys(headsetModes).map(key => <button type="button" data-action={'headset:' + key} key={key}
          aria-pressed={headphones === key} onClick={() => select(`headset:${key}`)}>{headsetModes[key]}</button>)}
      </div>
    </>}
    {/* Clear the menu's busy state before the one-shot opening nod arrives. */}
    {page === 'focus' && watchers.focusEnabled &&
      <FocusTimerCard preferences={watchers} beforeStart={() => flushSync(close)} />}
    {((page === 'focus' && !watchers.focusEnabled) || page === 'schedule') && <>
      <p>请在「时间与日程」中开启{titles[page]}并保存。</p>
      <button type="button" onClick={() => select('settings')}><Settings />偏好设置</button>
    </>}
  </aside>;
}
