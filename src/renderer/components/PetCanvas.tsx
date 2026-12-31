// SPDX-License-Identifier: MPL-2.0
import type { EntertainmentContext } from '../../shared/entertainment';
import { reportChatTouch } from '../chat-context-report';
import type { LifeIntervals } from '../../shared/life-intervals';
import type { CompanionshipContext, CompanionMessage } from '../../shared/companionship';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import type { Framing, MoodId, PanelSide, Posture, SpriteManifest, SpriteSlot } from '../../shared/types';
import type { InteractionKind } from '../data/scripts';
import { LunaPlaceholder } from './LunaPlaceholder';
import { MotionPet } from './MotionPet';
import type { MotionHost } from '../../motion/player';
import type { Sheet } from '../../motion/pose-sheet';
import type { Activity } from '../../motion/behavior';
import type { LightEffectsConfig } from '../../motion/effects';
import type { AsahiConfig } from '../../motion/asahi';
import type { WorkDirector } from '../work';
import type { DialogueReactions } from '../reactions';
import type { QuietState } from '../quiet';
import type { MenuAnchor } from './QuickMenu';

interface PetCanvasProps {
  onUsage?: (act: (id: string) => void) => void;
  beforeAction?: (id: string) => void;
  loadFurniture?: import('../../motion/furniture').FurnitureLoader;
  furniture?: import('../../shared/furniture').FurnitureSettings;
  onFurniture?: (kind?: import('../../shared/furniture').FurnitureArt) => void;
  onSayNow?: () => void;
  onQuickMenu?: (anchor: MenuAnchor) => void;
  motionSource?: string;
  sheet?: Sheet;
  director?: WorkDirector;
  reactions?: DialogueReactions;
  quiet?: QuietState;
  framing?: Framing;
  posture?: Posture;
  autoStretch?: boolean;
  autoTea?: boolean;
  lifeIntervals?: Partial<LifeIntervals>;
  onPostureChange?: (posture: Posture) => void;
  motionHeight?: number;
  closeHeight?: number;
  poseBlocked?: boolean;
  quotaBlocked?: boolean;
  bubbleVisible?: boolean;
  returnBubble?: boolean;
  returnDisabled?: boolean;
  entertainment?: EntertainmentContext;
  entertainmentLine?: (text: string | null) => void;
  companionship?: CompanionshipContext;
  companionLine?: (message: CompanionMessage | null) => boolean;
  mediaDisabled?: boolean;
  sceneDisabled?: boolean;
  focusing?: boolean;
  focusDisabled?: boolean;
  focusBubble?: boolean;
  activity?: Activity;
  nightWindow?: { startMin: number; endMin: number };
  userTitle?: string;
  onMotionState?: (state: 'loading' | 'idle' | 'working' | 'ending' | 'fallback') => void;
  allowMotionLines?: boolean;
  onMotionLine?: (text: string) => void;
  effectsConfig?: LightEffectsConfig;
  asahiConfig?: AsahiConfig;
  mood: MoodId;
  manifest: SpriteManifest | null;
  scale: number;
  speaking: boolean;
  edgePeek: 'none' | 'left' | 'right';
  edgePeekEnabled: boolean;
  onInteract: (kind: InteractionKind) => void;
  onDoubleClick: () => void;
  onEdgePeekChange: (side: 'none' | 'left' | 'right') => void;
  onHoverPetChange: (hovering: boolean) => void;
  onDraggingChange: (dragging: boolean) => void;
  onSideCheck: () => void;
}

interface FloatingParticle {
  id: number;
  symbol: string;
  x: number;
  y: number;
  color: string;
}

// Only one actor owns hit testing at a time.
// Keeping the fallback in a separate component also stops its CSS breathing,
// sprite timers and global mouse listener while the dynamic actor is mounted.
export function PetCanvas(props: PetCanvasProps) {
  const [failed, setFailed] = useState('');
  const { director, reactions, quiet } = props;
  const current = useRef(props);
  current.current = props;
  const busy = useRef(false);
  const grab = useRef<{ x: number; y: number } | undefined>(undefined);
  const panelSide = (): PanelSide => document.querySelector('.luna-stage.align-right') ? 'right' : 'left';
  const host = useMemo<MotionHost>(() => ({
    touched: reportChatTouch,
    onHoverPoint: window.luna.onPetHover,
    hit: active => window.luna.setIgnoreMouseEvents(!active),
    dragStart: (x, y) => { grab.current = { x, y }; },
    dragMove: (dx, dy, cursor) => {
      window.luna.moveWindowBy({ dx, dy, cursor, ...(grab.current && { grab: grab.current }) });
      grab.current = undefined;
    },
    dragEnd: () => { grab.current = undefined; },
    background: quiet?.background,
    onQuietChange: quiet?.subscribe,
    onReturn: quiet?.onReturn,
    entertainmentLine: text => current.current.entertainmentLine?.(text),
    companionLine: message => current.current.companionLine?.(message) ?? false,
    onMedia: quiet?.onMedia,
    onScene: quiet?.onScene,
    onFocus: quiet?.onFocus,
    startAsahiToss: payload => window.luna.startAsahiToss?.(payload),
    moveAsahiToss: pos => window.luna.moveAsahiToss?.(pos),
    releaseAsahiToss: () => window.luna.releaseAsahiToss?.(),
    updateAsahiTossTarget: pos => window.luna.updateAsahiTossTarget?.(pos),
    cancelAsahiToss: () => window.luna.cancelAsahiToss?.(),
    onAsahiTossDone: cb => window.luna.onAsahiTossDone?.(cb) ?? (() => {}),
    onAsahiTossCancelled: cb => window.luna.onAsahiTossCancelled?.(cb) ?? (() => {}),
    ...(director && {
      menu: (x, y, native) => {
        // A right click can land on the peeked figure before another hover.
        if (current.current.edgePeek !== 'none' && current.current.framing === 'full')
          flushSync(() => current.current.onEdgePeekChange('none'));
        const show = current.current.onQuickMenu;
        if (!native && show) show({ x, y, busy: () => busy.current || director.approvalPending || director.awaiting });
        else window.luna.openPetMenu(busy.current, panelSide());
      },
      onAction: (listener: (id: string) => void) => window.luna.onPetAction(id => {
        if (id === 'usage') return current.current.onUsage?.(listener);
        if (current.current.beforeAction) flushSync(() => current.current.beforeAction?.(id));
        if (id === 'talk' && current.current.onSayNow) current.current.onSayNow();
        else listener(id);
      }),
      onTask: director.subscribe,
      onSubagent: director.subscribeSubagent,
      onWorkCue: director.subscribeWorkCue,
      daily: () => ({
        waiting: director.awaiting,
        approvalPending: director.approvalPending,
        approval: director.awaitingApproval,
        blocked: !!(current.current.poseBlocked || current.current.speaking),
        quotaBlocked: !!(current.current.quotaBlocked || current.current.speaking),
        bubble: !!current.current.bubbleVisible,
        returnBubble: current.current.returnBubble,
        returnDisabled: current.current.returnDisabled,
        entertainment: current.current.entertainment,
        companionship: current.current.companionship,
        mediaDisabled: current.current.mediaDisabled,
        sceneDisabled: current.current.sceneDisabled,
        focusing: current.current.focusing,
        autoStretch: current.current.autoStretch,
        autoTea: current.current.autoTea,
        stretchSeconds: current.current.lifeIntervals?.stretchSeconds,
        teaSeconds: current.current.lifeIntervals?.teaSeconds,
        teaRest: current.current.quiet?.focus.teaRest,
        nightWindow: current.current.nightWindow,
        focusDisabled: current.current.focusDisabled,
        focusBubble: current.current.focusBubble,
      }),
      onReaction: reactions?.subscribe,
      setWorkState: (phase: 'idle' | 'working' | 'ending', _demo: boolean, handsAvailable: boolean) => {
        busy.current = !handsAvailable;
        current.current.onMotionState?.(phase);
      },
    }),
  }), [director, reactions, quiet]);
  const source = props.motionSource;
  if (!source || failed === source) return <StaticPetCanvas {...props} />;
  return <MotionPet
    host={host}
    source={source}
    sheet={props.sheet}
    framing={props.framing}
    loadFurniture={props.loadFurniture}
    furnitureSettings={props.furniture}
    onFurniture={props.onFurniture}
    posture={props.posture}
    onPostureChange={props.onPostureChange}
    closeHeight={props.closeHeight}
    height={props.motionHeight ?? Math.round(400 * props.scale)}
    activity={() => props.activity}
    userTitle={() => props.userTitle}
    line={text => props.onMotionLine?.(text)}
    allowLines={() => !quiet?.active && props.allowMotionLines !== false}
    effectsConfig={props.effectsConfig}
    asahiConfig={props.asahiConfig}
    doubleClick={props.onDoubleClick}
    hover={props.onHoverPetChange}
    dragging={active => {
      props.onDraggingChange(active);
      if (active) props.onEdgePeekChange('none');
      else props.onSideCheck();
    }}
    onFailure={() => { setFailed(source); props.onMotionState?.('fallback'); }}
  />;
}

function StaticPetCanvas({
  quiet,
  mood,
  manifest,
  scale,
  speaking,
  edgePeek,
  onInteract,
  onDoubleClick,
  onEdgePeekChange,
  onHoverPetChange,
  onDraggingChange,
  onSideCheck,
}: PetCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const hitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const alphaDataRef = useRef<{ url: string; width: number; height: number; data: Uint8ClampedArray } | null>(null);
  // The native hit state survives React effects (including each blink/sprite change).
  const hit = useRef<{ hover: boolean; ignore?: boolean; point?: { clientX: number; clientY: number } }>({ hover: false });
  const retest = useRef<() => void>(() => {});

  const [blinking, setBlinking] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [bounceClass, setBounceClass] = useState('');
  const [particles, setParticles] = useState<FloatingParticle[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const pokeTimesRef = useRef<number[]>([]);
  const lastClickAtRef = useRef<number>(0);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    grab?: { x: number; y: number };
    startScreenX: number;
    startScreenY: number;
    lastScreenX: number;
    lastScreenY: number;
    pointerId: number;
  } | null>(null);

  useEffect(() => quiet?.subscribe((active, locked) => {
    if (active) setParticles([]);
    if (locked) {
      setBounceClass('');
      pokeTimesRef.current = [];
      lastClickAtRef.current = 0;
      if (dragStateRef.current) {
        dragStateRef.current = null;
        retest.current();
        setIsDragging(false);
        onDraggingChange(false);
      }
    }
  }), [quiet, onDraggingChange]);

  // Remember only the broken revision per slot. The directory watcher gives
  // a repaired PNG a new URL, so it can be used without restarting Luna.
  const [failedSprites, setFailedSprites] = useState<Partial<Record<SpriteSlot, string>>>({});
  const slots: SpriteSlot[] = [];
  if (mood === 'idle' && speaking) slots.push('idle_talk');
  if (mood === 'idle' && blinking) slots.push('idle_blink');
  slots.push(mood);
  if (mood !== 'idle') slots.push('idle');
  const activeSlot = slots.find(slot => {
    const image = manifest?.[slot];
    return image?.exists && image.url && image.url !== failedSprites[slot];
  });
  const activeSpriteUrl = activeSlot && manifest?.[activeSlot]?.url;

  // Natural periodic blink in idle/smug states
  useEffect(() => {
    if (mood !== 'idle' && mood !== 'smug') {
      setBlinking(false);
      return;
    }
    let timeoutId: number;
    let closeId: number;
    const schedule = () => {
      const delay = 3200 + Math.random() * 3400;
      timeoutId = window.setTimeout(() => {
        setBlinking(true);
        closeId = window.setTimeout(() => {
          setBlinking(false);
          schedule();
        }, 150);
      }, delay);
    };
    schedule();
    return () => {
      window.clearTimeout(timeoutId);
      window.clearTimeout(closeId);
    };
  }, [mood]);

  // Gentle speaking lip movement rhythm
  useEffect(() => {
    if (!speaking) {
      setTalkOpen(false);
      return;
    }
    const interval = window.setInterval(() => {
      setTalkOpen((v) => !v);
    }, 185);
    return () => window.clearInterval(interval);
  }, [speaking]);

  // Cache pixel alpha map whenever the loaded HD PNG changes
  const handleImageLoad = useCallback(() => {
    const img = imgRef.current;
    if (!activeSpriteUrl || !img || !img.naturalWidth || !img.naturalHeight) return;

    const canvas = hitCanvasRef.current ?? document.createElement('canvas');
    hitCanvasRef.current = canvas;
    const sampleMax = 256;
    const ratio = Math.min(1, sampleMax / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * ratio));
    const h = Math.max(1, Math.round(img.naturalHeight * ratio));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    try {
      if (!ctx) throw Error('无可用画布');
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      alphaDataRef.current = { url: activeSpriteUrl, width: w, height: h, data: imageData.data };
      retest.current();
    } catch {
      alphaDataRef.current = null;
      // A visible but unhittable legacy image would strand all controls.
      if (activeSlot && activeSpriteUrl) setFailedSprites(prev => ({ ...prev, [activeSlot]: activeSpriteUrl }));
    }
  }, [activeSlot, activeSpriteUrl]);

  useEffect(() => {
    if (!activeSpriteUrl) {
      alphaDataRef.current = null;
    }
  }, [activeSpriteUrl]);

  // Expose pixel-accurate hit-testing to parent via global mousemove listener
  useEffect(() => {
    const state = hit.current;

    const testPointHitsPet = (clientX: number, clientY: number): boolean => {
      const container = containerRef.current;
      if (!container) return false;
      const rect = container.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return false;
      }

      if (activeSpriteUrl) {
        const img = imgRef.current;
        const map = alphaDataRef.current;
        if (!img || !map || map.url !== activeSpriteUrl || !img.naturalWidth || !img.naturalHeight) return false;
        // object-fit: contain, bottom centre. Letterbox areas remain transparent.
        const box = img.getBoundingClientRect();
        const scale = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
        const width = img.naturalWidth * scale * box.width / img.clientWidth;
        const height = img.naturalHeight * scale * box.height / img.clientHeight;
        if (!(width > 0 && height > 0)) return false;
        const x = (clientX - box.left - (box.width - width) / 2) / width;
        const y = (clientY - box.bottom + height) / height;
        if (x < 0 || x >= 1 || y < 0 || y >= 1) return false;
        const pixel = Math.floor(y * map.height) * map.width + Math.floor(x * map.width);
        return map.data[pixel * 4 + 3] > 18;
      }

      // Built-in vector placeholder hit-test
      const el = document.elementFromPoint(clientX, clientY);
      return Boolean(el?.closest('[data-luna-hit="true"]'));
    };

    const handleGlobalMouseMove = (event: Pick<MouseEvent, 'clientX' | 'clientY'>) => {
      state.point = { clientX: event.clientX, clientY: event.clientY };
      if (dragStateRef.current?.active) return;

      const target = document.elementFromPoint(event.clientX, event.clientY);
      const overUi = Boolean(target?.closest('[data-interactive="true"]'));
      const overPet = testPointHitsPet(event.clientX, event.clientY);
      if (overPet !== state.hover) {
        state.hover = overPet;
        onHoverPetChange(overPet);
      }
      const shouldIgnore = !overUi && !overPet;
      if (shouldIgnore !== state.ignore) {
        state.ignore = shouldIgnore;
        window.luna.setIgnoreMouseEvents(shouldIgnore);
      }
    };

    const handleMouseLeave = () => {
      state.point = undefined;
      if (dragStateRef.current?.active) return;
      if (state.hover) {
        state.hover = false;
        onHoverPetChange(false);
      }
      if (!state.ignore) {
        state.ignore = true;
        window.luna.setIgnoreMouseEvents(true);
      }
    };

    retest.current = () => state.point ? handleGlobalMouseMove(state.point) : handleMouseLeave();
    retest.current();
    window.addEventListener('mousemove', handleGlobalMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);
    const offHover = window.luna.onPetHover?.(point => {
      if (point) handleGlobalMouseMove({ clientX: point.x, clientY: point.y });
      else handleMouseLeave();
    });
    return () => {
      offHover?.();
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [activeSpriteUrl, onHoverPetChange]);

  const spawnParticles = useCallback((symbol: string, color: string, count = 3) => {
    if (quiet?.active) return;
    const now = Date.now();
    const created: FloatingParticle[] = Array.from({ length: count }).map((_, idx) => ({
      id: now + idx,
      symbol,
      x: 34 + Math.random() * 34,
      y: 14 + Math.random() * 24,
      color,
    }));
    setParticles((prev) => [...prev.slice(-8), ...created]);
    window.setTimeout(() => {
      setParticles((prev) => prev.filter((p) => !created.some((c) => c.id === p.id)));
    }, 1150);
  }, [quiet]);

  const triggerBounce = useCallback((cls: string) => {
    setBounceClass('');
    const background = quiet?.background();
    requestAnimationFrame(() => {
      if (quiet?.locked || quiet?.background() !== background) return;
      setBounceClass(cls);
      window.setTimeout(() => setBounceClass(''), 520);
    });
  }, [quiet]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || quiet?.locked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      grab: { x: event.clientX, y: event.clientY },
      startScreenX: event.screenX,
      startScreenY: event.screenY,
      lastScreenX: event.screenX,
      lastScreenY: event.screenY,
      pointerId: event.pointerId,
    };
    hit.current.ignore = false;
    hit.current.point = { clientX: event.clientX, clientY: event.clientY };
    window.luna.setIgnoreMouseEvents(false);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state?.active || state.pointerId !== event.pointerId) return;

    const totalDx = event.screenX - state.startScreenX;
    const totalDy = event.screenY - state.startScreenY;
    if (!state.moved && Math.hypot(totalDx, totalDy) > 6) {
      state.moved = true;
      setIsDragging(true);
      onDraggingChange(true);
      onEdgePeekChange('none');
      onInteract('dragLift');
    }

    if (state.moved) {
      const dx = event.screenX - state.lastScreenX;
      const dy = event.screenY - state.lastScreenY;
      state.lastScreenX = event.screenX;
      state.lastScreenY = event.screenY;
      if (dx !== 0 || dy !== 0) {
        window.luna.moveWindowBy({ dx, dy, cursor: { x: event.screenX, y: event.screenY },
          ...(state.grab && { grab: state.grab }) });
        state.grab = undefined;
      }
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state?.active || state.pointerId !== event.pointerId) return;
    if (event.type === 'pointerup') handlePointerMove(event);
    dragStateRef.current = null;
    if (event.type === 'pointerup') hit.current.point = { clientX: event.clientX, clientY: event.clientY };
    else hit.current.point = undefined;
    retest.current();

    if (event.currentTarget.hasPointerCapture(state.pointerId)) {
      event.currentTarget.releasePointerCapture(state.pointerId);
    }

    if (state.moved) {
      setIsDragging(false);
      onDraggingChange(false);
      onSideCheck();

      onInteract('dragDrop');
      return;
    }

    if (event.type !== 'pointerup') return;
    // Click interaction (check double-click first)
    const now = Date.now();
    if (now - lastClickAtRef.current < 320) {
      lastClickAtRef.current = 0;
      onEdgePeekChange('none');
      onDoubleClick();
      return;
    }
    lastClickAtRef.current = now;

    if (edgePeek !== 'none') {
      onEdgePeekChange('none');
      triggerBounce('luna-bounce-hop');
      onInteract('bodyTap');
      return;
    }

    // Track rapid pokes for tsundere sulking trigger
    pokeTimesRef.current = [...pokeTimesRef.current.filter((t) => now - t < 3600), now];
    if (pokeTimesRef.current.length >= 4) {
      pokeTimesRef.current = [];
      triggerBounce('luna-bounce-shake');
      spawnParticles('💢', '#e84a70', 2);
      onInteract('rapidPoke');
      return;
    }

    const rect = containerRef.current?.getBoundingClientRect();
    const relY = rect ? (event.clientY - rect.top) / rect.height : 0.5;

    if (relY < 0.32) {
      triggerBounce('luna-bounce-pat');
      spawnParticles('✦', '#f7b2c4', 3);
      onInteract('headpat');
    } else if (relY < 0.52) {
      triggerBounce('luna-bounce-hop');
      spawnParticles('♥', '#ef6a8d', 2);
      onInteract('cheekPoke');
    } else {
      triggerBounce('luna-bounce-hop');
      spawnParticles('✧', '#e5ddf5', 2);
      onInteract('bodyTap');
    }
  };

  const baseWidth = Math.round(310 * scale);
  const baseHeight = Math.round(400 * scale);

  const peekClass =
    edgePeek === 'right'
      ? 'luna-peek-right'
      : edgePeek === 'left'
        ? 'luna-peek-left'
        : '';

  return (
    <div
      ref={containerRef}
      className={`luna-pet-stage mood-${mood} ${peekClass} ${isDragging ? 'is-dragging' : ''} ${bounceClass}`}
      style={{ width: `${baseWidth}px`, height: `${baseHeight}px` }}
      onContextMenu={event => {
        event.preventDefault();
        if (quiet?.locked || dragStateRef.current?.active) return;
        onEdgePeekChange('none');
        window.luna.openPetMenu(false, document.querySelector('.luna-stage.align-right') ? 'right' : 'left');
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
    >
      {/* Mood ambient overlays */}
      {mood === 'sleepy' && (
        <div className="luna-ambient-zzz" aria-hidden="true">
          <span>Z</span>
          <span>z</span>
          <span>z</span>
        </div>
      )}
      {mood === 'thinking' && (
        <div className="luna-ambient-think" aria-hidden="true">
          <span>✦</span>
          <span>✧</span>
        </div>
      )}
      {mood === 'blush' && <div className="luna-ambient-rose" aria-hidden="true" />}

      {/* Click interaction particles */}
      {particles.map((p) => (
        <span
          key={p.id}
          className="luna-particle"
          style={{ left: `${p.x}%`, top: `${p.y}%`, color: p.color }}
        >
          {p.symbol}
        </span>
      ))}

      {/* Sprite artwork: real HD PNG when available, refined vector Luna fallback otherwise */}
      <div className="luna-sprite-breath">
        {activeSlot && activeSpriteUrl ? (
          <img
            key={activeSpriteUrl}
            ref={imgRef}
            crossOrigin="anonymous"
            src={activeSpriteUrl}
            alt="樱小路露娜"
            className="luna-sprite-img"
            draggable={false}
            onLoad={handleImageLoad}
            onError={() => {
              alphaDataRef.current = null;
              setFailedSprites(prev => ({ ...prev, [activeSlot]: activeSpriteUrl }));
            }}
          />
        ) : (
          <LunaPlaceholder mood={mood} blinking={blinking} talking={speaking && talkOpen} />
        )}
      </div>
    </div>
  );
}
