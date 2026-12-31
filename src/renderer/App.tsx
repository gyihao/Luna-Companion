// SPDX-License-Identifier: MPL-2.0
import { useManor } from './components/Manor';
import { defaultEntertainment, type EntertainmentSession } from '../shared/entertainment';
import { defaultCompanionship, type CompanionInvitation, type CompanionMessage } from '../shared/companionship';
import type { LifeCue } from '../shared/life-cue';
import { useCallback, useMemo, useEffect, useRef, useState } from 'react';
import { Activity, Camera, EyeOff, MessageCircle, Settings } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type ChatMessage,
  type ChatSnapshot,
  type ChatStreamEvent,
  type LunaSettings,
  type MoodId,
  type PlatformStatusItem,
  type PlatformStatusSnapshot, type WorkTicket,
  type Posture,
  type ProviderKind,
  type QuietChange,
  type QuietSnapshot,
  type SpriteManifest,
  type WatcherEvent,
  type WindowBoundsInfo,
} from '../shared/types';
import { useChatPrivacy, type ChatPrivacy } from './components/useChatPrivacy';
import { MiniChat } from './components/MiniChat';
import { MiniTimerWidget } from './components/MiniTimerWidget';
import { detachPosition, runningTimer } from '../shared/mini-timer';
import { parseTimeMinutes } from '../shared/time-window';
import { lunaLine } from '../shared/persona';
import { quickUsage } from '../shared/quick-usage';
import type { ApiUsage } from '../shared/api-budget';
import { QuickMenu, UsagePopup, type MenuAnchor } from './components/QuickMenu';
import type { FocusUpdate } from '../shared/focus-timer';
import { PetCanvas } from './components/PetCanvas';
import { SettingsModal } from './components/SettingsModal';
import { SpeechBubble } from './components/SpeechBubble';
import { StatusCard } from './components/StatusCard';
import { pickLunaScript, READING_LINES, type InteractionKind } from './data/scripts';
import type { Sheet } from '../motion/pose-sheet';
import { activeScale, actorWidth, bubblePlacement, fitActor, settleStage, stagePlacement, timerPlacement } from '../shared/stage';
import { dockPlacement, peekAtDrop } from '../shared/desktop-stage';
import { WorkDirector } from './work';
import { QuietState } from './quiet';
import { DialogueReactions } from './reactions';
import { useChatContextReport } from './chat-context-report';
import { backgroundPaused } from '../shared/pauses';
import { scenePace } from '../shared/guide';
import { resolveBubble, SpeechPace } from './chatter';

import { currentEvent, mayFinishLine } from '../shared/work-triggers';
import { usesWorkEvents, useWorkRemarks } from './work-remarks';
import { useActiveRemarks } from './active-remarks';
import { type BubbleKind, type RemarkScene, trimSpeech } from '../shared/remarks';
import { remarkScene, useDisplayedRemark } from './remark-bubbles';

// Each watcher owns its child count. A live task from a different source
// must never keep a disconnected or finished source's assistants on screen.
function activeChildren(item: PlatformStatusItem | undefined, enabled: boolean, directing = false): number {
  if (!enabled || !item?.connected || (item.state !== 'running' && item.state !== 'waiting')) return 0;
  // A waiting parent can keep its helpers on screen. If its source also
  // has a running task the aggregate count cannot tell us who owns them.
  if (directing && (item.state !== 'running' || item.tasks?.some(t => t.state === 'waiting'))) return 0;
  const count = item.activeSubagents ?? 0;
  if (!Number.isSafeInteger(count) || count <= 0) return 0;
  return item.tasks?.some(task => task.id && (task.state === 'running' || task.state === 'waiting')) ? count : 0;
}

function blocksWork(scene?: RemarkScene) {
  return scene === 'game' || scene === 'video';
}

export function App({
  motionSource,
  sheet,
  loadFurniture,
  detachedPanels = false,
}: { motionSource?: string; sheet?: Sheet; detachedPanels?: boolean;
     loadFurniture?: import('../motion/furniture').FurnitureLoader } = {}) {
  const [director] = useState(() => new WorkDirector());
  const [reactions] = useState(() => new DialogueReactions());
  const [quiet] = useState(() => new QuietState());
  const [focusing, setFocusing] = useState(false);
  const [background, setBackground] = useState(quiet.background);
  const silenced = background.locked || background.doNotDisturb;
  const [motionState, setMotionState] = useState<'loading' | 'idle' | 'working' | 'ending' | 'fallback'>(
    motionSource ? 'loading' : 'fallback');
  const [shownPosture, setShownPosture] = useState<Posture>('stand');
  const [sceneArt, setSceneArt] = useState<import('../shared/furniture').FurnitureArt>();
  const [viewport, setViewport] = useState(() => [window.innerWidth, window.innerHeight]);
  const [clippedTop, setClippedTop] = useState(0);
  const [clippedBottom, setClippedBottom] = useState(0);
  const [settings, setSettings] = useState<LunaSettings>(DEFAULT_SETTINGS);
  const [waitingForLayout, setWaitingForLayout] = useState(detachedPanels);
  const [session, setSession] = useState<EntertainmentSession>({ signal: { music: false, video: false, game: false } });
  useEffect(() => {
    let cancelled = false, received = false;
    const off = window.luna.onEntertainment?.(next => {
      received = true;
      setSession(next);
    });
    window.luna.getEntertainment?.().then(next => {
      if (next?.signal && !received && !cancelled) setSession(next);
    }).catch(() => { /* Older isolated hosts have no automatic signals. */ });
    return () => { cancelled = true; off?.(); };
  }, []);
  const [manifest, setManifest] = useState<SpriteManifest | null>(null);
  const latestPlatform = useRef<PlatformStatusSnapshot | null>(null);
  const workBubble = useRef<WorkTicket | null>(null);
  const workFallback = useRef<Partial<Record<WorkTicket['source'], { seq: number; text: string }>>>({});
  const initialPlatform = useRef<PlatformStatusSnapshot | null>(null);
  const [platformStatus, setPlatformStatus] = useState<PlatformStatusSnapshot | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadId, setThreadId] = useState('');
  const [hasArchive, setHasArchive] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);
  const [recentEvents, setRecentEvents] = useState<WatcherEvent[]>([]);

  const [mood, setMood] = useState<MoodId>('idle');
  const [bubbleText, setBubbleText] = useState('');
  const [bubbleVisible, setBubbleVisible] = useState(false);
  const [invitation, setInvitation] = useState<CompanionInvitation>();
  const [motionLine, setMotionLine] = useState('');
  const [pace] = useState(() => new SpeechPace());
  const nextReadingLine = useRef(0);
  const [mutedRound, setMutedRound] = useState(0);
  const bubbleKind = useRef<BubbleKind | null>(null);
  const bubbleIsScheduleRef = useRef(false);
  const bubbleSerial = useRef(0);
  const onlineBubble = useRef(false);
  const askingForLine = useRef(false);
  const bubbleScene = useRef<RemarkScene | undefined>(undefined);
  const bubbleSource = useRef('');
  const liveSession = useRef(session);
  liveSession.current = session;

  const [chatOpen, setChatOpen] = useState(false);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [gesturesOpen, setGesturesOpen] = useState(false);
  const closeMenu = useCallback(() => { setMenu(null); setGesturesOpen(false); }, []);
  const [usage, setUsage] = useState<ApiUsage | null>();
  const [usagePinned, setUsagePinned] = useState(false);
  const [usageHover, setUsageHover] = useState(false);
  const usageSerial = useRef(0);
  const reportSerial = useRef(0);
  const quickMenuEnabled = settings.manor?.quickMenu !== false && !background.locked;
  useEffect(() => { if (!quickMenuEnabled) closeMenu(); }, [quickMenuEnabled, closeMenu]);
  const [statusOpen, setStatusOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [initialBudget, setInitialBudget] = useState(false);
  const [hoveringPet, setHoveringPet] = useState(false);
  const [hoveringDock, setHoveringDock] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [edgePeek, setEdgePeek] = useState<'none' | 'left' | 'right'>('none');
  const [panelSide, setPanelSide] = useState<'left' | 'right'>('left');

  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');

  const bubbleTimerRef = useRef<number | null>(null);
  const displayedSeconds = useRef(0);
  const moodSettleTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<LunaSettings>(settings);
  const chatOpenRef = useRef<boolean>(chatOpen);
  const activeRequestIdRef = useRef<string | null>(activeRequestId);
  const { temporary, mode, change: changeTemporary } = useChatPrivacy(activeRequestIdRef, setMessages,
    setPendingImage, setStreamingText, setUsingFallback, setActiveRequestId);
  useEffect(() => {
    if (!chatOpen || settingsOpen) changeTemporary(false);
  }, [chatOpen, settingsOpen, changeTemporary]);
  const threadRef = useRef('');
  const dockTimer = useRef<number | undefined>(undefined);
  const trackPet = useCallback((over: boolean) => {
    window.clearTimeout(dockTimer.current);
    if (over) { setHoveringPet(true); setEdgePeek('none'); }
    else dockTimer.current = window.setTimeout(() => setHoveringPet(false), 420);
  }, []);
  useEffect(() => {
    const update = () => {
      setViewport([window.innerWidth, window.innerHeight]);
      if (detachedPanels) return; // The main process picks the monitor under the actor, not the transparent window.
      const top = (window.screen as Screen & { availTop?: number }).availTop;
      if (top !== undefined) setClippedTop(Math.max(0, top - window.screenY));
    };
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      window.clearTimeout(dockTimer.current);
    };
  }, [detachedPanels]);

  settingsRef.current = settings;
  chatOpenRef.current = chatOpen;
  const hideBubble = useCallback(() => {
    if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = null;
    bubbleHoverRef.current = false;
    bubbleHoldSerialRef.current = null;
    setInvitation(undefined);
    bubbleSerial.current++;
    workBubble.current = null;
    bubbleKind.current = null;
    bubbleIsScheduleRef.current = false;
    bubbleSource.current = '';
    setBubbleVisible(false);
  }, []);
  const acceptQuiet = useCallback((next: QuietSnapshot) => {
    if (!quiet.update(next)) return;
    if (quiet.locked) changeTemporary(false);
    setBackground(quiet.background());
    if (!quiet.active) return;
    if (quiet.locked || quiet.away) reactions.cancel();
    if (director.externalRound) setMutedRound(director.externalRound);
    setMotionLine('');
    if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current);
    if (moodSettleTimerRef.current !== null) window.clearTimeout(moodSettleTimerRef.current);
    hideBubble();
    setMood(!quiet.locked && activeRequestIdRef.current ? 'thinking' : 'idle');
  }, [director, reactions, quiet, hideBubble, changeTemporary]);
  const acceptPlatform = useCallback((next: PlatformStatusSnapshot, initial = false) => {
    const previousRound = director.externalRound;
    if (!director.update(next, initial)) return;
    if (director.externalRound) {
      // Consume even a round that started and resumed between two paints.
      if (quiet.active) setMutedRound(director.externalRound);
      if (bubbleKind.current === 'welcome' || ((director.externalRound !== previousRound || director.approvalPending ||
          !director.externalRunning) && (bubbleKind.current === 'return' || bubbleKind.current === 'focus'))) hideBubble();
    }
    latestPlatform.current = next;
    if (initial) initialPlatform.current = next;
    setPlatformStatus(next);
  }, [director, quiet, hideBubble]);
  const adoptThread = useCallback((thread: ChatSnapshot) => {
    changeTemporary(false);
    reactions.reset();
    if (activeRequestIdRef.current) director.chat(activeRequestIdRef.current, 'cancel');
    threadRef.current = thread.threadId;
    activeRequestIdRef.current = null;
    setThreadId(thread.threadId);
    setHasArchive(thread.hasArchive);
    setMessages(thread.messages);
    setPendingImage(null);
    setStreamingText('');
    setUsingFallback(false);
    setActiveRequestId(null);
    hideBubble();
    setMood('idle');
  }, [director, reactions, hideBubble, changeTemporary]);

  const scheduleMoodSettle = useCallback((nextMood: MoodId, delayMs = 11000) => {
    if (moodSettleTimerRef.current) {
      window.clearTimeout(moodSettleTimerRef.current);
      moodSettleTimerRef.current = null;
    }
    if (nextMood === 'idle' || nextMood === 'sleepy') return;
    moodSettleTimerRef.current = window.setTimeout(() => {
      if (!activeRequestIdRef.current) {
        setMood('idle');
      }
    }, delayMs);
  }, []);

  const bubbleHoverRef = useRef(false);
  const bubbleHoldSerialRef = useRef<number | null>(null);
  const showBubble = useCallback(
    (text: string, nextMood?: MoodId, durationMs = 7600, kind: BubbleKind = 'normal', generated?: RemarkScene | false) => {
      if (!quiet.allowsBubble(kind)) return;
      if (kind !== 'focus') bubbleIsScheduleRef.current = false;
      workBubble.current = null;
      bubbleKind.current = kind;
      const serial = ++bubbleSerial.current;
      if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = null;
      const display = (value: string, ms: number) => {
        const dynamicMs = Math.min(22000, Math.max(ms, 4500 + value.length * 110));
        displayedSeconds.current = dynamicMs / 1000;
        setBubbleText(value);
        if (nextMood) {
          setMood(nextMood);
          scheduleMoodSettle(nextMood, Math.max(dynamicMs + 2500, 10000));
        }
        const arm = (delay: number) => {
          bubbleTimerRef.current = window.setTimeout(() => {
            if (serial !== bubbleSerial.current) return;
            if (bubbleHoverRef.current) { bubbleHoldSerialRef.current = serial; return; }
            hideBubble();
          }, delay);
        };
        arm(dynamicMs);
      };
      const preferences = settingsRef.current.remarks;
      onlineBubble.current = !!generated;
      bubbleScene.current = generated || remarkScene(kind, liveSession.current);
      bubbleSource.current = kind === 'entertainment' ? JSON.stringify(liveSession.current) : '';
      const scene = generated === undefined && !backgroundPaused(settingsRef.current) && preferences?.online && preferences.chance > 0 &&
        settingsRef.current.activeProvider !== 'offline' &&
        (kind === 'entertainment' ? preferences.scenes : preferences.mode === 'ai') && bubbleScene.current;
      if (scene && window.luna.generateRemark && !chatOpenRef.current && !activeRequestIdRef.current) {
        // Reserve this bubble during the short request. Never replace a
        // line already read or reopen it after a touch or interruption.
        setBubbleText('');
        void resolveBubble(window.luna.generateRemark(scene), text, () => serial === bubbleSerial.current, (line, ai) => {
          if (!quiet.allowsBubble(kind) || activeRequestIdRef.current || chatOpenRef.current ||
              window.document?.hidden || scene !== remarkScene(kind, liveSession.current) ||
              (kind === 'entertainment' && bubbleSource.current !== JSON.stringify(liveSession.current))) { hideBubble(); return; }
          onlineBubble.current = ai && !!settingsRef.current.remarks?.online;
          if (onlineBubble.current) display(line, preferences.duration * 1000);
          else display(text, durationMs);
        });
      } else display(text, durationMs);
      setBubbleVisible(true);
    },
    [scheduleMoodSettle, hideBubble, quiet],
  );

  const ordinary = useRef(settings.remarks);
  const eventRoom = (s: LunaSettings, spend = false) => pace.event(s.remarks, performance.now(),
    !!s.guide?.adaptive, s.guide?.workRate === 'often', spend);
  const entertainmentLine = useCallback((text: string | null) => {
    if (!text) {
      if (bubbleKind.current === 'entertainment' && !onlineBubble.current) hideBubble();
    } else if (!bubbleKind.current && !activeRequestIdRef.current && settingsRef.current.appearance.motionLines !== false) {
      const prefs = ordinary.current;
      if (pace.take(prefs, performance.now(), !!settingsRef.current.guide?.adaptive)) showBubble(text, undefined, prefs.duration * 1000, 'entertainment');
    }
  }, [hideBubble, showBubble, pace]);
  const ownBubble = bubbleVisible && bubbleKind.current === 'entertainment';
  const companionBubble = bubbleVisible && (bubbleKind.current === 'invite' ||
    bubbleKind.current === 'companion' || bubbleKind.current === 'motion');
  const companionLine = useCallback((message: CompanionMessage | null) => {
    if (!message) {
      if (bubbleKind.current === 'companion' || bubbleKind.current === 'motion' || bubbleKind.current === 'invite') hideBubble();
      return false;
    }
    const manualOnPage = message.manual && director.externalRunning && !director.approvalPending && !director.awaiting;
    if (bubbleKind.current || activeRequestIdRef.current || settingsRef.current.appearance.motionLines === false ||
        quiet.active || quiet.focus.focusing || (director.busy && !manualOnPage) || chatOpenRef.current || window.document?.hidden) return false;
    if (!message.manual && !pace.take(ordinary.current, performance.now(), !!settingsRef.current.guide?.adaptive || (!message.localOnly && !message.invite))) return false;
    setInvitation(message.invite);
    showBubble(message.text, undefined, message.duration * 1000,
      message.invite ? 'invite' : message.localOnly ? 'motion' : 'companion');
    return true;
  }, [director, quiet, hideBubble, showBubble, pace]);
  const manor = useManor(settings.manor, session.signal.game);
  const entertainmentActive = !!(session.manual || session.signal.game || session.signal.music || session.signal.video);
  const reading = motionState === 'working' && director.externalRunning && !director.approvalPending;
  const staticActor = !motionSource || motionState === 'fallback';
  const controlsBusy = isDragging || !!menu ||
    hoveringDock || chatOpen || statusOpen || settingsOpen || edgePeek !== 'none' || !!motionLine;
  const interacting = (motionState !== 'idle' && !reading) || controlsBusy;
  const desktopBusy = interacting || hoveringPet;
  const blockReturn = !settings.watchers.awayEnabled || desktopBusy || focusing;
  const blockFocus = (!settings.watchers.focusEnabled && !settings.watchers.scheduleEnabled) ||
    (staticActor ? controlsBusy : interacting) || silenced || !!activeRequestId;
  const busyRef = useRef({ interacting, controlsBusy, hoveringPet, reading });
  busyRef.current = { interacting, controlsBusy, hoveringPet, reading };
  // Right-clicking Start can leave a pointer over the pet for a few frames.
  const canReact = useCallback((allowHover = false, staticReminder = false) => !!threadRef.current &&
    !(staticReminder ? busyRef.current.controlsBusy : busyRef.current.interacting) &&
    (allowHover || !busyRef.current.hoveringPet) && !window.document?.hidden &&
    (!director.busy || (busyRef.current.reading && director.externalRunning && !director.approvalPending)) &&
    !activeRequestIdRef.current && !bubbleKind.current, [director]);
  const [pendingQuote, setPendingQuote] = useState<string | null>(null);
  const [journalUnread, setJournalUnread] = useState(false);
  const [focusSnapshot, setFocusSnapshot] = useState<import('../shared/focus-timer').FocusSnapshot | undefined>(undefined);
  const [scheduleDue, setScheduleDue] = useState(false);
  const scheduleRevision = useRef(-1);
  useEffect(() => {
    let mounted = true;
    void window.luna.getJournalUnread?.().then(u => { if (mounted) setJournalUnread(Boolean(u)); }).catch(() => {});
    const off = window.luna.onJournalUnread?.(u => setJournalUnread(Boolean(u)));
    return () => { mounted = false; off?.(); };
  }, []);
  const hideFocus = useCallback(() => {
    if (bubbleKind.current === 'focus') {
      bubbleIsScheduleRef.current = false;
      hideBubble();
    }
  }, [hideBubble]);
  const speakReminder = useCallback((line: string) => {
    bubbleIsScheduleRef.current = false;
    if (settingsRef.current.appearance.motionLines !== false) showBubble(line, undefined, 4600, 'focus');
  }, [showBubble]);
  const speakScheduleReminder = useCallback((line: string) => {
    setScheduleDue(true);
    if (settingsRef.current.appearance.motionLines !== false) {
      bubbleIsScheduleRef.current = true;
      showBubble(line, undefined, 6000, 'focus');
    }
  }, [showBubble]);
  const acceptFocus = useCallback((update: FocusUpdate) => {
    setFocusSnapshot(prev => !prev || update.snapshot.revision > prev.revision ? update.snapshot : prev);
    const wasFocusing = quiet.focus.focusing;
    quiet.focus.accept(update, () => settingsRef.current.watchers.focusEnabled && !quiet.active && canReact(update.cue === 'start'),
      settingsRef.current.persona, speakReminder, hideFocus);
    if (!wasFocusing && quiet.focus.focusing) {
      // Invalidate even an in-flight turn that returns after a short focus session.
      if (['idle', 'work', 'entertainment', 'companion', 'invite', 'return'].includes(bubbleKind.current ?? '')) hideBubble();
      else if (!bubbleKind.current) bubbleSerial.current++;
    }
    setFocusing(quiet.focus.focusing);
  }, [quiet, canReact, speakReminder, hideFocus, hideBubble]);
  useEffect(() => window.luna.onScheduleCue?.(cue => {
    if (!Number.isSafeInteger(cue.revision) || cue.revision <= scheduleRevision.current) return;
    scheduleRevision.current = cue.revision;
    quiet.focus.schedule(cue, () => settingsRef.current.watchers.scheduleEnabled && !quiet.active && canReact(false, staticActor),
      settingsRef.current.persona, speakScheduleReminder, hideFocus, staticActor);
  }), [quiet, canReact, speakScheduleReminder, hideFocus, staticActor]);
  useEffect(() => window.luna.onScheduleCleared?.(revision => {
    if (!Number.isSafeInteger(revision) || revision < scheduleRevision.current) return;
    scheduleRevision.current = revision;
    setScheduleDue(false);
    quiet.focus.cancel('schedule');
  }), [quiet]);
  useEffect(() => {
    if (blockFocus || settings.appearance.motionLines === false) hideFocus();
  }, [blockFocus, settings.appearance.motionLines, hideFocus]);
  const acceptLiveQuiet = useCallback((next: QuietChange) => {
    const away = quiet.away;
    acceptQuiet(next);
    if (!away || !next.returned || quiet.active || !canReact()) return;
    const { watchers, appearance, persona, remarks } = settingsRef.current;
    if (!watchers.awayEnabled || !quiet.tryReturn(next.returned)) return;
    if (next.returned === 'long' && appearance.activity !== 'quiet' && appearance.motionLines !== false &&
        pace.takeReturn(ordinary.current, performance.now())) {
      const line = pickLunaScript('returned', persona.userTitle, persona.tone);
      showBubble(line.text, undefined, remarks.duration * 1000, 'return');
    }
  }, [acceptQuiet, canReact, quiet, pace, showBubble]);
  useEffect(() => {
    if (blockReturn && bubbleKind.current === 'return') hideBubble();
  }, [blockReturn, hideBubble]);
  useEffect(() => {
    const onVisibility = () => {
      if (window.document.hidden && (askingForLine.current || bubbleKind.current === 'return' || bubbleKind.current === 'focus')) hideBubble();
    };
    window.document?.addEventListener('visibilitychange', onVisibility);
    return () => window.document?.removeEventListener('visibilitychange', onVisibility);
  }, [hideBubble]);

  const movement = useRef(0);
  const applyStageBounds = useCallback((bounds: WindowBoundsInfo) => {
    const place = stagePlacement(bounds);
    setClippedTop(place.clippedTop);
    setClippedBottom(Math.max(0, bounds.y + bounds.height - bounds.workArea.y - bounds.workArea.height));
    setPanelSide(place.side);
  }, []);
  useEffect(() => window.luna.onStageBounds?.(bounds => {
    movement.current++;
    setEdgePeek('none');
    applyStageBounds(bounds);
  }), [applyStageBounds]);
  const checkWindowSide = useCallback(async (release = false) => {
    const version = ++movement.current;
    const bounds = await (release && detachedPanels && window.luna.finishWindowDrag
      ? window.luna.finishWindowDrag() : window.luna.getWindowBounds());
    if (version !== movement.current) return;
    if (detachedPanels) {
      applyStageBounds(bounds);
      if (release) {
        const frame = document.querySelector('.luna-motion, .luna-pet-stage');
        setEdgePeek(frame ? peekAtDrop(bounds, frame.getBoundingClientRect(),
          settingsRef.current.appearance.edgePeekEnabled) : 'none');
      }
      return;
    }
    // The standalone preview still uses an inline panel beside the actor.
    const frame = release && document.querySelector('.luna-motion')?.closest('.luna-avatar-wrapper');
    if (frame) {
      const place = settleStage(bounds, frame.getBoundingClientRect(), settingsRef.current.appearance.edgePeekEnabled);
      // The native frame may have been shortened near a monitor's top edge.
      // Refit once on drop, also when no horizontal compensation was needed.
      const column = frame.closest<HTMLElement>('.luna-anchor-column');
      if (column) column.style.translate = '';
      window.luna.setWindowPosition(place.x, place.y);
      setClippedTop(Math.max(0, bounds.workArea.y - place.y));
      setPanelSide(place.side);
      setEdgePeek(place.edge);
      return;
    }
    applyStageBounds(bounds);
  }, [applyStageBounds, detachedPanels]);

  // Bootstrap settings, history, and sprite manifest
  useEffect(() => {
    let mounted = true;
    // Subscribe first. A late initial snapshot cannot undo a newer lock
    // or turn a quick lock/unlock during startup into a delayed welcome.
    const offQuiet = window.luna.onQuietChanged?.(acceptLiveQuiet);
    const offFocus = window.luna.onFocusChanged?.(acceptFocus);
    const offMedia = window.luna.onMediaCue?.(cue => {
      quiet.acceptMedia(cue, settingsRef.current.watchers.mediaEnabled === true && canReact());
    });
    const offScene = window.luna.onSceneCue?.(cue => {
      quiet.acceptScene(cue, settingsRef.current.watchers.foregroundEnabled === true && canReact());
    });
    void Promise.all([
      Promise.resolve(window.luna.getSettings()).then(async loaded => {
        if (loaded.watchers.focusEnabled) {
          const snapshot = await window.luna.getFocusTimer?.().catch(() => null);
          if (mounted && snapshot) acceptFocus({ snapshot, issuedAt: 0 });
        }
        return loaded;
      }),
      window.luna.getHistory(),
      window.luna.getSpriteManifest(),
      window.luna.getPlatformStatus(),
      Promise.resolve(window.luna.getQuiet?.()).catch(() => null),
    ]).then(([loadedSettings, loadedHistory, loadedManifest, loadedPlatform, initialQuiet]) => {
      if (!mounted) return;
      const receivedPush = quiet.ready;
      if (initialQuiet) acceptQuiet(initialQuiet);
      else if (!receivedPush) {
        // Legacy hosts have no quiet IPC. If the live query fails, keep
        // automatic speech off until the next valid push, without blocking chat.
        acceptQuiet({ revision: 0, manual: initialQuiet === null || !!loadedSettings.watchers.quietMode,
          locked: false, suspended: false });
      }
      setWaitingForLayout(false);
      setManifest(loadedManifest);
      acceptPlatform(loadedPlatform, true);
      void checkWindowSide();
      if (threadRef.current) return;
      setSettings(loadedSettings);
      adoptThread(loadedHistory);

      const welcome = pickLunaScript(
        'welcome',
        loadedSettings.persona.userTitle,
        loadedSettings.persona.tone,
      );
      if (!receivedPush && !director.busy && !quiet.focus.focusing) showBubble(welcome.text, welcome.mood, 6500, 'welcome');
    }).catch(() => {
      // Leave the local fallback and its menu accessible even if startup IPC failed.
      if (mounted) setWaitingForLayout(false);
    });

    return () => {
      mounted = false;
      offQuiet?.();
      offFocus?.();
      offMedia?.();
      offScene?.();
    };
  }, [adoptThread, checkWindowSide, showBubble, director, quiet, acceptQuiet, acceptLiveQuiet, acceptPlatform, canReact, acceptFocus]);

  // Subscribe to IPC push streams
  useEffect(() => {
    const unsubs = [
      window.luna.onSpritesUpdated((nextManifest) => setManifest(nextManifest)),
      window.luna.onPlatformStatus(acceptPlatform),
      window.luna.onSettingsChanged(({ settings: next, thread }) => {
        const previous = settingsRef.current;
        const workAuthKey = (r: LunaSettings['remarks']) => JSON.stringify([
          r.online, r.work, r.readCodex, r.readAntigravity, r.shareWork,
          r.readCodexSteps, r.shareCodexSteps, r.shareCodexContext, r.routes,
        ]);
        const workChanged = workBubble.current && (next.activeProvider !== previous.activeProvider ||
          workAuthKey(next.remarks) !== workAuthKey(previous.remarks));
        if (workChanged || (onlineBubble.current && !next.remarks?.online) ||
            (next.appearance.motionLines === false && bubbleKind.current !== 'reply' && bubbleKind.current !== 'normal'))
          hideBubble();
        if (!thread && next.activeProvider !== settingsRef.current.activeProvider) reactions.reset();
        settingsRef.current = next;
        if (!next.watchers.scheduleEnabled) {
          quiet.focus.cancel('schedule');
          setScheduleDue(false);
        }
        if (!next.watchers.focusEnabled) quiet.focus.cancel('focus');
        setSettings(next);
        if (!next.appearance.edgePeekEnabled) setEdgePeek('none');
        if (thread) adoptThread(thread);
      }),
      window.luna.onToggleChat(() => {
        setEdgePeek('none');
        if (detachedPanels) {
          window.luna.togglePanel('chat');
          return;
        }
        setStatusOpen(false);
        setChatOpen((prev) => !prev);
      }),
      window.luna.onOpenSettings(() => {
        setEdgePeek('none');
        if (detachedPanels) {
          window.luna.openPanel('settings');
          return;
        }
        setSettingsOpen(true);
      }),
      ...(detachedPanels
        ? [
            window.luna.onPanelsChanged((vis) => {
              setChatOpen(vis.chat);
              setStatusOpen(vis.status);
              setSettingsOpen(vis.settings);
            }),
            window.luna.onChatStarted((evt) => {
              if (evt.temporary || evt.threadId !== threadRef.current) return;
              if (activeRequestIdRef.current === evt.requestId) return;
              activeRequestIdRef.current = evt.requestId;
              if (!quiet.locked) {
                reactions.begin(evt.requestId, evt.provider, evt.text, settingsRef.current.persona.userTitle);
                setMood('thinking');
              }
              director.chat(evt.requestId, 'work');
              setUsingFallback(false);
              setStreamingText('');
              setActiveRequestId(evt.requestId);
              hideBubble();
            }),
          ]
        : []),
      window.luna.onWatcherEvent((evt) => {
        if (evt.source === 'clock-care' && (quiet.focus.focusing || bubbleKind.current === 'focus')) return;
        setRecentEvents((prev) => [evt, ...prev].slice(0, 12));
        if (quiet.active || activeRequestIdRef.current || bubbleKind.current === 'reply') return;
        if (evt.bubbleText && !chatOpenRef.current) {
          // A verified result gets one bubble. Keep its local wording at
          // hand if online generation is unavailable, never defer approval.
          if ((evt.source === 'codex' || evt.source === 'antigravity') && latestPlatform.current &&
              (evt.status === 'idle' || evt.status === 'error')) {
            const source = evt.source === 'codex' ? 'codex' : 'antigravity';
            const item = latestPlatform.current[source], seq = item.workEvent?.seq;
            const prefs = settingsRef.current;
            if (seq && (item.workEvent?.kind === 'done' || item.workEvent?.kind === 'error') &&
                currentEvent(prefs, { source, seq }, item) && !quiet.focus.focusing &&
                !blocksWork(remarkScene('entertainment', liveSession.current)) && !director.awaiting && !director.approvalPending &&
                eventRoom(prefs)) {
              workFallback.current[source] = { seq, text: evt.bubbleText };
              return;
            }
          }
          if (evt.source === 'clock-care' && (evt.title === '深夜催睡' || evt.title === '深夜提醒')) {
            reactions.nudgeSleepy();
          }
          showBubble(evt.bubbleText, evt.moodHint ?? 'idle', 9000);
        } else if (evt.moodHint) {
          setMood(evt.moodHint);
        }
      }),
      window.luna.onChatStream((evt: ChatStreamEvent) => {
        if (evt.requestId !== activeRequestIdRef.current || !!evt.temporary !== mode.current) return;
        if (evt.temporary) {
          if (evt.type === 'fallback') {
            setUsingFallback(true);
            setStreamingText('');
          } else if (evt.type === 'delta') setStreamingText(prev => prev + (evt.delta ?? ''));
          else if (evt.type === 'done' || evt.type === 'error') {
            setMessages(prev => [...prev, {
              id: 'private-' + evt.requestId, role: 'assistant', temporary: true, createdAt: Date.now(),
              text: evt.fullText || evt.error || '已结束回复。', error: evt.type === 'error' && !evt.cancelled,
              provider: evt.provider, fallbackUsed: evt.fallbackUsed,
            }]);
            setStreamingText('');
            activeRequestIdRef.current = null;
            setActiveRequestId(null);
          }
          return;
        }

        if (evt.type === 'fallback') {
          reactions.cancel();
          setStreamingText('');
          setUsingFallback(true);
          return;
        }

        if (evt.type === 'mood' && evt.mood) {
          if (!quiet.locked && !quiet.away) setMood(evt.mood);
          return;
        }

        if (evt.type === 'delta' && evt.delta) {
          setStreamingText((prev) => prev + evt.delta);
          return;
        }

        if (evt.type === 'done') {
          const finalText = evt.fullText ?? '';
          director.chat(evt.requestId, (evt.fallbackUsed && evt.provider === 'offline') || !finalText.trim() ? 'error' : 'done');
          if (quiet.locked || quiet.away) reactions.cancel();
          else reactions.complete(evt);
          const finalMood = evt.mood ?? 'idle';
          setMessages((prev) => [
            ...prev,
            {
              id: `luna-${Date.now()}`,
              role: 'assistant',
              text: finalText,
              mood: finalMood,
              provider: evt.provider,
              fallbackUsed: evt.fallbackUsed,
              createdAt: Date.now(),
            },
          ]);
          setStreamingText('');
          activeRequestIdRef.current = null;
          setActiveRequestId(null);
          if (quiet.locked || quiet.away) return;
          setMood(finalMood);
          scheduleMoodSettle(finalMood, 14000);

          if (!chatOpenRef.current && finalText) {
            const snippet = trimSpeech(finalText, 90) ?? `${Array.from(finalText).slice(0, 88).join('')}…`;
            showBubble(evt.fallbackUsed ? (evt.provider === 'offline' ? '离线回应 · ' : '备用模型 · ') + snippet : snippet, finalMood, 8200, 'reply');
          }
          return;
        }

        if (evt.type === 'error') {
          reactions.cancel();
          director.chat(evt.requestId, evt.cancelled ? 'cancel' : 'error');
          const finalMood = evt.cancelled ? 'idle' : 'annoyed';
          setMessages((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: 'assistant',
              text: evt.error || '连接似乎出现了一点小状况，请检查设置后再试一次。',
              mood: finalMood,
              provider: evt.provider,
              createdAt: Date.now(),
              error: !evt.cancelled,
            },
          ]);
          setStreamingText('');
          activeRequestIdRef.current = null;
          setActiveRequestId(null);
          if (quiet.locked || quiet.away) return;
          setMood(finalMood);
          scheduleMoodSettle(finalMood, 9000);
        }
      }),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
      bubbleSerial.current++;
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
      if (moodSettleTimerRef.current) window.clearTimeout(moodSettleTimerRef.current);
    };
  }, [adoptThread, scheduleMoodSettle, showBubble, hideBubble, director, reactions, detachedPanels, quiet, acceptPlatform]);

  useEffect(() => {
    if (detachedPanels) {
      window.luna.reportMotionState(motionState);
    }
  }, [detachedPanels, motionState]);

  // Keep the clock running across gestures. A skipped slot is never made up.
  const idleBlocked = useRef(false);
  const [localTurn, setLocalTurn] = useState(0);
  const [moment, setMoment] = useState<LifeCue>();
  const life = settings.autonomy?.mode !== 'classic' && !silenced && !focusing &&
    !entertainmentActive && !director.busy ? moment : undefined;
  useEffect(() => {
    let expiry: number | undefined;
    const off = window.luna.onLifeCue?.(cue => {
      window.clearTimeout(expiry);
      const at = Date.now(), remaining = cue ? cue.until - at : 0;
      if (!cue || remaining <= 0 || at < cue.since || settingsRef.current.autonomy?.mode === 'classic' ||
          quiet.active || quiet.focus.focusing || director.busy || window.document.hidden) {
        setMoment(undefined);
        return;
      }
      const offset = performance.now() - at;
      setMoment({ action: cue.action, since: (cue.since + offset) / 1000, until: (cue.until + offset) / 1000 });
      expiry = window.setTimeout(() => setMoment(undefined), remaining);
      const s = settingsRef.current;
      if (cue.action === 'ask' && s.autonomy?.interact && s.appearance.motionLines && s.companionship.invitations &&
          !busyRef.current.interacting && !bubbleKind.current && !chatOpenRef.current && !activeRequestIdRef.current &&
          pace.take(ordinary.current, performance.now())) {
        showBubble('现在，愿意陪我说会儿话吗？', undefined, s.remarks.duration * 1000, 'companion', false);
      }
    });
    return () => { off?.(); window.clearTimeout(expiry); };
  }, [director, pace, quiet, showBubble]);
  const onlineClock = !backgroundPaused(settings) && settings.remarks.online && settings.remarks.chance > 0 && settings.activeProvider !== 'offline';
  const liveCompanionship = !!(motionSource && sheet?.reactions && motionState !== 'fallback');
  idleBlocked.current = !!life || liveCompanionship || entertainmentActive || settingsOpen || statusOpen || isDragging || !!motionLine ||
    motionState === 'working' || motionState === 'ending' || settings.appearance.motionLines === false;
  useEffect(() => {
    if (silenced || onlineClock || liveCompanionship || settings.appearance.motionLines === false) return;
    const prefs = ordinary.current;
    const timer = window.setInterval(() => {
      if (quiet.background() !== background) return;
      const blocked = quiet.focus.focusing || idleBlocked.current || chatOpenRef.current || !!activeRequestIdRef.current ||
        director.busy || !!bubbleKind.current || !!window.document?.hidden;
      if (blocked || !pace.take(prefs, performance.now())) return;
      const line = pickLunaScript(
        'idleChatter',
        settingsRef.current.persona.userTitle,
        settingsRef.current.persona.tone,
      );
      showBubble(line.text, line.mood, prefs.duration * 1000, 'idle');
    }, (prefs.minSeconds + prefs.maxSeconds) * 500);

    return () => window.clearInterval(timer);
  }, [settings.remarks, settings.appearance.motionLines, pace, showBubble,
    director, silenced, quiet, background, liveCompanionship, onlineClock]);

  const handleInteract = useCallback(
    (kind: InteractionKind) => {
      if (activeRequestIdRef.current) return;
      const line = pickLunaScript(
        kind,
        settingsRef.current.persona.userTitle,
        settingsRef.current.persona.tone,
      );
      showBubble(line.text, line.mood, kind === 'dragLift' ? 3600 : 6500, 'touch');
    },
    [showBubble],
  );

  const dismissUsage = useCallback(() => {
    usageSerial.current++;
    setUsage(undefined);
    setUsagePinned(false);
    setUsageHover(false);
    if (reportSerial.current && bubbleSerial.current === reportSerial.current) hideBubble();
  }, [hideBubble]);
  useEffect(() => {
    if (usage === undefined || usagePinned || usageHover) return;
    const timer = window.setTimeout(dismissUsage, 5000);
    return () => window.clearTimeout(timer);
  }, [usage, usagePinned, usageHover, dismissUsage]);
  useEffect(() => {
    if (silenced || chatOpen || settingsOpen || menu || (!usagePinned && isDragging)) dismissUsage();
  }, [silenced, chatOpen, settingsOpen, isDragging, menu, usagePinned, dismissUsage]);
  const showUsage = async (act: (id: string) => void) => {
    const ticket = ++usageSerial.current;
    const value = await window.luna.getApiUsage().catch(() => null);
    if (ticket !== usageSerial.current || quiet.locked || window.document?.hidden) return;
    setUsage(value);
    const prefs = settingsRef.current;
    if (quiet.active || quiet.focus.focusing || activeRequestIdRef.current || chatOpenRef.current ||
        director.approvalPending || director.awaiting || bubbleKind.current === 'reply') return;
    act(value ? 'light:proud' : 'light:puzzled');
    if (prefs.appearance.motionLines === false) return;
    const line = value ? quickUsage(value, prefs.apiBudget, prefs.persona).speech : lunaLine(prefs.persona,
      '咦，账本竟打不开了。等会儿再来找我核账吧。', '账本打不开。总不能让我凭空报个数吧？', '这会儿翻不开账本呢。晚些时候再一起看吧。');
    // Budget information never goes into chat, remark history or an AI prompt.
    showBubble(line, undefined, 5000, 'normal');
    reportSerial.current = bubbleSerial.current;
  };
  const beforeAction = (id: string) => {
    if (!id.startsWith('reaction:') && !['tea','stretch','blink','smile','shy','sleepy'].includes(id)) return;
    dismissUsage();
    if (bubbleKind.current !== 'reply' && !director.approvalPending && !director.awaiting) hideBubble();
    setMotionLine('');
  };

  const sayNow = async () => {
    const blocked = () => quiet.active || quiet.focus.focusing || chatOpenRef.current ||
      activeRequestIdRef.current || window.document?.hidden || settingsRef.current.appearance.motionLines === false;
    if (askingForLine.current || blocked()) return;
    const { remarks: prefs, activeProvider, persona } = settingsRef.current;
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    hideBubble();
    const serial = bubbleSerial.current;
    const at = movement.current;
    let result: string | null = null;
    if (!backgroundPaused(settingsRef.current) && prefs.online && activeProvider !== 'offline') {
      askingForLine.current = true;
      try {
        result = await window.luna.generateRemark('manual');
      } catch { /* The offline line below is also the IPC failure path. */ }
      finally { askingForLine.current = false; }
    }
    if (serial !== bubbleSerial.current || at !== movement.current || blocked()) return;
    if (result && !backgroundPaused(settingsRef.current) && settingsRef.current.remarks.online && settingsRef.current.activeProvider === activeProvider) {
      showBubble(result, undefined, prefs.duration * 1000, 'idle', 'idle');
      if (!director.busy) reactions.remark(result, activeProvider);
    } else {
      // Use a local-only kind, even if automatic idle lines prefer AI.
      const line = pickLunaScript('idleChatter', persona.userTitle, persona.tone);
      showBubble(line.text, line.mood, 6500, 'touch');
    }
  };

  const handleSendChat = useCallback((text: string, imageDataUrl?: string, privacy: ChatPrivacy = {}) => {
    if (!!privacy.temporary !== mode.current) return false;
    if (quiet.locked || !threadId || threadRef.current !== threadId || activeRequestIdRef.current) return false;
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`, temporary: privacy.temporary,
      role: 'user',
      text,
      imageDataUrl,
      provider: settingsRef.current.activeProvider,
      createdAt: Date.now(),
    };

    activeRequestIdRef.current = requestId;
    if (!privacy.temporary) {
      reactions.begin(requestId, settingsRef.current.activeProvider, text, settingsRef.current.persona.userTitle);
      director.chat(requestId, 'work');
      setMood('thinking');
    }
    setUsingFallback(false);
    setMessages((prev) => [...prev, userMsg]);
    setStreamingText('');
    setActiveRequestId(requestId);
    hideBubble();

    void window.luna.sendChat({ requestId, threadId, text, imageDataUrl, ...privacy }).catch(() => {
      if (activeRequestIdRef.current !== requestId) return;
      reactions.cancel();
      if (!privacy.temporary) director.chat(requestId, 'error');
      activeRequestIdRef.current = null;
      setActiveRequestId(null);
      setStreamingText('');
      setMood('idle');
      setMessages((prev) => [...prev, {
        id: 'err-' + requestId, role: 'assistant', createdAt: Date.now(), temporary: privacy.temporary,
        text: '这次对话中断了，没有自动重发。', error: true,
      }]);
    });
    return true;
  }, [threadId, director, reactions, hideBubble, quiet]);

  const handleAbortChat = useCallback(() => {
    if (!activeRequestIdRef.current) return;
    reactions.cancel();
    void window.luna.abortChat(activeRequestIdRef.current);
  }, [reactions]);

  const handleClearHistory = useCallback(async (forgetMemory: boolean) => {
    if (!threadId || activeRequestIdRef.current) return;
    const next = await window.luna.clearHistory(threadId, forgetMemory);
    if (threadRef.current === threadId) adoptThread(next);
  }, [threadId, adoptThread]);

  const handleCaptureScreen = useCallback(async (valid?: () => boolean) => {
    if (quiet.locked || !threadId || activeRequestIdRef.current) return;
    const img = detachedPanels ? await window.luna.requestPetCapture?.() : await window.luna.captureScreen();
    if (img && (valid?.() ?? true) && !quiet.locked && threadRef.current === threadId && !activeRequestIdRef.current) {
      setEdgePeek('none');
      if (typeof img === 'string') {
        setPendingImage(img);
        setChatOpen(true);
        setStatusOpen(false);
      }
      showBubble(
        lunaLine(settingsRef.current.persona, '图截好了。说吧，想请我替你瞧瞧哪一处？',
          '图截好了。哪一处非得我亲自过目？', '图截好了。指给我看吧，{user}，我们一起瞧瞧。'),
        'thinking',
        4500,
      );
    }
  }, [showBubble, threadId, detachedPanels, quiet]);

  const handleSaveSettings = useCallback(async (next: Partial<LunaSettings>) => {
    await window.luna.saveSettings(next);
  }, []);

  const handleQuickSwitchProvider = useCallback(async (kind: ProviderKind) => {
    await window.luna.saveSettings({ activeProvider: kind });
  }, []);

  const showDock =
    !menu && (hoveringPet || hoveringDock || chatOpen || statusOpen) && !isDragging && (detachedPanels || !settingsOpen);
  const allowLines = !silenced && settings.appearance.motionLines !== false && !activeRequestId && !bubbleVisible &&
    !chatOpen && !settingsOpen && motionState !== 'fallback';
  const round = motionState === 'working' && threadId ? director.externalRound : 0;
  const localLine = motionSource && allowLines ? motionLine : '';
  const entertainmentScene = remarkScene('entertainment', session);
  const paceScene = entertainmentScene || (round ? 'work' :
    life?.action === 'read' || (settings.furniture?.enabled && settings.furniture.mode === 'read' &&
    settings.appearance.framing === 'full') ? 'read' : 'idle');
  const aiPrefs = useMemo(() => {
    const p = scenePace(settings, paceScene === 'companion' ? 'idle' : paceScene);
    const adjusted = backgroundPaused(settings) ? { ...p, online:false } : p;
    return settings.guide?.silent ? { ...adjusted, hourly:0 } : adjusted;
  }, [settings, paceScene]);
  ordinary.current = aiPrefs;
  const chatting = useRef(false);
  useEffect(() => {
    if (chatting.current && !activeRequestId && settings.guide?.adaptive) pace.afterChat(performance.now());
    chatting.current = !!activeRequestId;
  }, [activeRequestId, pace, settings.guide?.adaptive]);
  const workBlocked = blocksWork(entertainmentScene);
  const online = aiPrefs.online && settings.activeProvider !== 'offline';
  const aiScene = settings.appearance.motionLines === false ? undefined :
    entertainmentScene ? (online && aiPrefs.scenes ? entertainmentScene : undefined)
    : round ? (settings.watchers.announceTaskBubbles && mutedRound !== round ? 'work' : undefined)
    : director.busy || !online || life ? undefined : 'idle';
  const aiKey = aiScene ? JSON.stringify([aiScene, round, settings.activeProvider, entertainmentScene && session.signal]) : '';
  const byEvent = usesWorkEvents(settings, platformStatus);
  useWorkRemarks({
    settings, status: platformStatus, initial: platformStatus === initialPlatform.current,
    serial: () => bubbleSerial.current,
    blocked: () => !!(silenced || quiet.active || quiet.focus.focusing || workBlocked || quiet.away ||
      director.approvalPending || director.awaiting || window.document?.hidden || activeRequestIdRef.current ||
      chatOpenRef.current || !eventRoom(settings)),
    blockReason: () => quiet.focus.focusing ? 'focus' : workBlocked ? 'media' : chatOpenRef.current ||
      activeRequestIdRef.current ? 'chat' : !eventRoom(settings) ? 'limit' : 'quiet',
    statusOpen,
    occupied: () => !!(askingForLine.current || settingsOpen || statusOpen || menu || isDragging ||
      edgePeek !== 'none' || motionLine || bubbleKind.current || motionState === 'loading'),
    display(text, ticket) {
      const local = workFallback.current[ticket.source];
      const line = text || (local?.seq === ticket.seq && local.text);
      if (!line || !eventRoom(settings, true)) return;
      showBubble(line, undefined, aiPrefs.duration * 1000, 'work', text ? 'work' : false);
      workBubble.current = ticket;
    },
  });
  useActiveRemarks({
    prefs: aiPrefs, scene: byEvent && aiScene === 'work' ? undefined : aiScene, key: aiKey,
    serial: () => bubbleSerial.current,
    blocked: () => !!(askingForLine.current || silenced || quiet.active || quiet.focus.focusing || !allowLines || statusOpen || menu ||
      isDragging || edgePeek !== 'none' || motionLine || !pace.ready(aiPrefs, performance.now()) || director.approvalPending || director.awaiting || bubbleKind.current ||
      window.document?.hidden || activeRequestIdRef.current || chatOpenRef.current || motionState === 'ending' ||
      motionState === 'loading' || (aiScene === 'work' ? !director.externalRunning || director.externalRound !== round || quiet.background() !== background : !entertainmentScene && director.busy)),
    display(scene, text) {
      if (scene === 'idle' && !text && liveCompanionship) {
        setLocalTurn(t => t + 1);
        return;
      }
      const kind = scene === 'work' ? 'work' : scene === 'idle' ? 'idle' : 'entertainment';
      if (!pace.take(aiPrefs, performance.now())) return;
      const fallback = () => scene === 'work' ? READING_LINES[nextReadingLine.current++ % READING_LINES.length]
        : scene === 'music' ? lunaLine(settings.persona, '嘘，这一首，容我再听一会儿。', '选曲的眼光倒还不错。下一首让我来挑。', '这一首，陪我再听一会儿吧。')
        : scene === 'game' ? lunaLine(settings.persona, '我就坐在这里，当你的头一位观众。', '尽管玩，我姑且忍住不指挥你。', '照你的步调来吧。我在这里陪你。')
        : scene === 'video' ? lunaLine(settings.persona, '坐近些。旁边这个位置，给我留着吧。', '说好只陪你看一会儿的……再坐一会儿也罢。', '靠近些吧，两个人一起看才有趣。')
        : pickLunaScript('idleChatter', settings.persona.userTitle, settings.persona.tone).text;
      showBubble(text || fallback(), scene === 'work' ? 'thinking' : undefined, aiPrefs.duration * 1000, kind, text ? scene : false);
      if (text && scene === 'idle') reactions.remark(text, settings.activeProvider);
    },
  });
  useEffect(() => {
    const ticket = workBubble.current;
    if (bubbleKind.current === 'work' && ticket) {
      if (!platformStatus || !mayFinishLine(settings, ticket, platformStatus[ticket.source]) || workBlocked ||
          director.approvalPending || director.awaiting) hideBubble();
      return;
    }
    if (bubbleKind.current === 'work' && aiScene !== 'work') { hideBubble(); return; }
    if (bubbleKind.current === 'entertainment' && bubbleSource.current !== JSON.stringify(session)) {
      hideBubble();
      return;
    }
    if (onlineBubble.current && !aiScene) hideBubble();
  }, [aiKey, aiScene, session, hideBubble, online, settings, platformStatus]);
  const framing = (staticActor || sheet?.standing) && settings.appearance.framing === 'full' ? 'full' : 'close';
  const scale = activeScale(settings.appearance, framing);
  const closeHeight = sheet && fitActor(scale, viewport[0], viewport[1]);
  const height = staticActor ? Math.round(400 * scale) :
    framing === 'full' ? fitActor(scale, viewport[0], viewport[1], framing) : closeHeight;
  const columnWidth = staticActor ? Math.round(310 * scale) :
    closeHeight && actorWidth(scale, viewport[0], viewport[1], framing);
  const fixed = framing === 'full' && settings.furniture?.enabled && settings.furniture.mode !== 'free'
    ? settings.furniture.mode : undefined;
  const posture = fixed ? fixed === 'read' ? 'cross' : 'sit' :
    framing === 'full' ? settings.appearance.posture ?? 'stand' : 'stand';
  // The seated drawing is lower in the same canvas. Keep the bubble near the
  // actual head while leaving the canvas, dock and window anchor in place.
  const chair = shownPosture === 'cross' ? sheet?.cross : shownPosture === 'sit' ? sheet?.seated : undefined;
  const headDrop = staticActor ? 0 : sceneArt && height && framing === 'full' ? (sceneArt === 'arrival' ? 0 : Math.round(height * 145 / 810))
    : framing === 'full' && chair && height
    ? Math.round(height * chair.registration.drop / chair.height) : 0;
  useChatContextReport(settings.chatContext, detachedPanels, motionState, framing, shownPosture,
    threadId, !quiet.active && !quiet.away && !background.locked, settings.memoryPolicy?.touch);
  const [measuredBubbleH, setMeasuredBubbleH] = useState(196);
  const prevBubbleAtRef = useRef<'above' | 'side' | undefined>(undefined);
  // Pinning only moves the clock. A one-shot schedule reminder stays with
  // Luna and never requires the floating window to read the agenda.
  const activeTimer = settings.appearance.miniTimerPinned ? undefined : runningTimer(focusSnapshot);
  const followTimer = settings.appearance.miniTimerWidget !== false && !quiet.active &&
    edgePeek === 'none' && (activeTimer || scheduleDue);
  const dock = detachedPanels ? dockPlacement(viewport[1], clippedTop, clippedBottom) : undefined;
  const slot = height ? timerPlacement(viewport[1], height, headDrop, clippedTop) : undefined;
  const timer = followTimer ? slot : undefined;
  const bubbleAt = timer?.side ? 'side' : height
    ? bubblePlacement(timer?.bubbleHeight ?? viewport[1], height, headDrop, measuredBubbleH, prevBubbleAtRef.current,
      timer ? 0 : clippedTop)
    : undefined;
  const bubbleTop = bubbleAt === 'side' && !timer?.side ? slot?.top ?? 0 : 0;
  if (bubbleAt) prevBubbleAtRef.current = bubbleAt;
  const showingLine = (bubbleVisible || !!localLine) && !chatOpen && (detachedPanels || !settingsOpen) &&
    !(statusOpen && !detachedPanels && bubbleAt === 'side');
  useDisplayedRemark(showingLine, localLine ? 'motion' : bubbleKind.current,
    localLine || bubbleText, localLine ? 0 : bubbleSerial.current, !localLine && onlineBubble.current, settings.remarks,
    localLine ? undefined : bubbleScene.current);
  const asahiMode: 'smart' | 'off' = settings.appearance.asahiMode === 'off' || settings.appearance.asahiEnabled === false
    ? 'off'
    : 'smart';
  const asahiEnabled = asahiMode !== 'off';
  const asahiAlwaysCount = Math.max(1, Math.min(3, settings.appearance.asahiAlwaysCount ?? 1));
  const nightWindow = useMemo(() => ({
    startMin: parseTimeMinutes(settings.watchers.lateNightStart ?? settings.watchers.lateNightHour, 23 * 60),
    endMin: parseTimeMinutes(settings.watchers.lateNightEnd, 5 * 60),
  }), [settings.watchers.lateNightStart, settings.watchers.lateNightHour, settings.watchers.lateNightEnd]);
  const activeSubagents = asahiEnabled
    ? activeChildren(platformStatus?.codex, settings.watchers.codexEnabled)
      + activeChildren(platformStatus?.antigravity, settings.watchers.antigravityEnabled)
    : 0;
  const directingCount = activeSubagents
    ? activeChildren(platformStatus?.codex, settings.watchers.codexEnabled, true)
      + activeChildren(platformStatus?.antigravity, settings.watchers.antigravityEnabled, true)
    : 0;

  // Park optional actions while the user is in a panel or the pet is tucked away.
  const baseCompany = settings.companionship ?? defaultCompanionship;
  // Automatic lines share SpeechPace across scenes. Repeated manual selections
  // never spend that allowance or silence the next requested gesture.
  const company = { ...baseCompany, duration: aiPrefs.duration, hourlyLines: -1,
    speech: { min: aiPrefs.minSeconds, max: aiPrefs.maxSeconds, chance: 100 },
    followChance: aiPrefs.follow };
  const baseMedia = settings.entertainment ?? defaultEntertainment;
  const mediaRhythm = (scene: 'game' | 'video' | 'music') => ({ ...baseMedia[scene],
    lineSeconds: Math.round((aiPrefs.minSeconds + aiPrefs.maxSeconds) / 2) });
  const sceneSettings = { ...baseMedia, hourlyLines: aiPrefs.hourly, game: mediaRhythm('game'),
    video: mediaRhythm('video'), music: mediaRhythm('music') };
  const poseBlocked = background.locked || (!!menu && !gesturesOpen) || chatOpen || statusOpen || settingsOpen || edgePeek !== 'none';
  useEffect(() => {
    window.luna.setPanelSide(panelSide);
  }, [panelSide]);

  return (
    <div className={`luna-stage align-${panelSide}`} data-free-drag={detachedPanels || undefined} {...manor}>
      {usage !== undefined && <UsagePopup usage={usage} budget={settings.apiBudget} side={panelSide}
        pinned={usagePinned} onTogglePin={() => setUsagePinned(p => !p)} onHoverChange={setUsageHover}
        onOpenHistory={() => {
          dismissUsage();
          if (!detachedPanels) { setInitialBudget(true); setSettingsOpen(true); }
          else window.luna.openBudgetPanel?.();
        }}
        close={dismissUsage} />}
      {menu && quickMenuEnabled && <QuickMenu onGesturesChange={setGesturesOpen} anchor={menu} side={panelSide} manual={session.manual}
        settings={settings} journalUnread={journalUnread}
        framing={framing} posture={shownPosture} close={closeMenu} select={(action, keepOpen) => {
          if (!keepOpen) closeMenu();
          if (!detachedPanels && action === 'chat') {
            setStatusOpen(false);
            setChatOpen(open => !open);
          } else if (!detachedPanels && action === 'settings') setSettingsOpen(true);
          else window.luna.openPetMenu(menu.busy(), panelSide, action);
        }} />}
      {/* Expandable MiniChat panel (inline fallback when detached panels are off) */}
      {!detachedPanels && (
        <MiniChat
          key={threadId}
          open={Boolean(threadId) && chatOpen && !settingsOpen}
          hasArchive={hasArchive}
          usingFallback={usingFallback}
          compatUrl={settings.openaiCompat.baseUrl}
          side={panelSide}
          messages={messages}
          streamingText={streamingText}
          isStreaming={Boolean(activeRequestId)}
          activeProvider={settings.activeProvider}
          userTitle={settings.persona.userTitle}
          pendingImage={pendingImage}
          asahiChatAvatar={settings.appearance.asahiChatAvatar !== false}
          pendingQuote={pendingQuote}
          onPendingQuoteConsumed={() => setPendingQuote(null)}
          onPendingImageChange={(img) => {
            if (threadRef.current === threadId) setPendingImage(img);
          }}
          onSend={handleSendChat}
          onAbort={handleAbortChat}
          guide={settings.guide}
          temporary={temporary}
          onTemporary={changeTemporary}
          onClear={handleClearHistory}
          onCaptureScreen={handleCaptureScreen}
          onOpenSettings={() => setSettingsOpen(true)}
          onClose={() => setChatOpen(false)}
        />
      )}

      {/* Compact StatusCard (inline fallback when detached panels are off) */}
      {!detachedPanels && (
        <StatusCard
          settings={settings}
          focus={settings.watchers}
          key={settings.agyCli.binaryPath}
          open={statusOpen && !chatOpen && !settingsOpen}
          side={panelSide}
          activeProvider={settings.activeProvider}
          platformStatus={platformStatus}
          motionState={motionState}
          recentEvents={recentEvents}
          onSwitchProvider={(kind) => void handleQuickSwitchProvider(kind)}
          onOpenSettings={() => {
            setStatusOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setStatusOpen(false)}
        />
      )}

      {/* Luna avatar anchor zone */}
      <div className={`luna-anchor-column side-${panelSide}`} data-framing={columnWidth && framing} data-bubble={bubbleAt}
        data-timer={timer?.side ? 'side' : undefined}
        style={columnWidth ? {width: columnWidth,
          ...(dock && { '--dock-bottom': dock.bottom + 'px' }),
          ...(bubbleTop > 0 && { '--bubble-top': bubbleTop + 'px' }),
          ...(timer?.side && { '--timer-top': timer.top + 'px' })} : undefined}>
        <SpeechBubble
          bubbleKind={bubbleIsScheduleRef.current ? 'schedule' : 'normal'}
          source={localLine ? 'local' : onlineBubble.current ? 'ai' :
            bubbleKind.current === 'reply' || bubbleKind.current === 'welcome' ||
            (bubbleKind.current === 'normal' && reportSerial.current !== bubbleSerial.current) ? undefined : 'local'}
          invite={bubbleKind.current === 'invite' ? invitation : undefined}
          text={localLine || bubbleText}
          mood={mood}
          visible={showingLine}
          side={panelSide}
          onMeasureHeight={setMeasuredBubbleH}
          onInteract={() => {
            bubbleHoverRef.current = true;
            if (bubbleTimerRef.current !== null) {
              window.clearTimeout(bubbleTimerRef.current);
              bubbleTimerRef.current = null;
              bubbleHoldSerialRef.current = bubbleSerial.current;
            }
          }}
          onHoverChange={hovering => {
            bubbleHoverRef.current = hovering;
            if (!hovering && bubbleHoldSerialRef.current === bubbleSerial.current) {
              bubbleHoldSerialRef.current = null;
              const serial = bubbleSerial.current;
              bubbleTimerRef.current = window.setTimeout(() => {
                if (serial === bubbleSerial.current && !bubbleHoverRef.current) hideBubble();
              }, 1500);
            }
          }}
          onDismiss={() => { bubbleIsScheduleRef.current = false; bubbleHoverRef.current = false; bubbleHoldSerialRef.current = null; hideBubble(); setMotionLine(''); setMutedRound(round); }}
          onOpenChat={() => {
            const isSched = bubbleIsScheduleRef.current;
            const quote = (localLine || bubbleText || '').trim();
            bubbleIsScheduleRef.current = false;
            hideBubble();
            if (isSched) {
              setScheduleDue(false);
              if (detachedPanels) window.luna.openSchedulePanel?.();
              else { setChatOpen(false); setStatusOpen(true); }
              return;
            }
            if (detachedPanels) {
              window.luna.openPanel('chat', quote ? { pendingQuote: quote } : undefined);
              return;
            }
            if (quote) setPendingQuote(quote);
            setStatusOpen(false);
            setChatOpen(true);
          }}
        />
        {followTimer && <MiniTimerWidget
          side={panelSide}
          focus={activeTimer}
          scheduleDue={scheduleDue}
          onOpenStatus={() => {
            if (detachedPanels) window.luna.openPanel('status');
            else { setChatOpen(false); setStatusOpen(true); }
          }}
          onOpenSchedule={() => {
            setScheduleDue(false);
            if (detachedPanels) window.luna.openSchedulePanel?.();
            else { setChatOpen(false); setStatusOpen(true); }
          }}
          onDetach={capsule => {
            const version = movement.current;
            void window.luna.getWindowBounds().then(b => {
              if (version !== movement.current || quiet.active) return;
              return window.luna.setTimerPinned?.(detachPosition(b, viewport, capsule));
            }).catch(() => {});
          }}
        />}

        <div className="luna-avatar-wrapper" data-peek={edgePeek}
          style={headDrop ? { marginTop: -headDrop } : undefined}
          onPointerDownCapture={event => {
            if (round && event.target instanceof HTMLCanvasElement) setMutedRound(round);
          }}>
          {/* Subtle gothic glass floating action pill revealed on hover */}
          <div
            data-interactive="true"
            data-horizontal={dock?.horizontal || undefined}
            className={`luna-hover-dock side-${panelSide} ${showDock ? 'is-visible' : ''}`}
            onMouseEnter={() => setHoveringDock(true)}
            onMouseLeave={() => setHoveringDock(false)}
          >
            <button
              type="button"
              className={`luna-dock-btn ${chatOpen ? 'is-active' : ''}`}
              onClick={() => {
                setEdgePeek('none');
                if (detachedPanels) {
                  window.luna.togglePanel('chat');
                  return;
                }
                setStatusOpen(false);
                setChatOpen((v) => !v);
              }}
              title="与露娜对话"
            >
              <MessageCircle size={15} />
            </button>
            <button
              type="button"
              className="luna-dock-btn"
              onClick={() => void handleCaptureScreen()}
              title="一键截屏给露娜看"
            >
              <Camera size={15} />
            </button>
            <button
              type="button"
              className={`luna-dock-btn ${statusOpen ? 'is-active' : ''}`}
              onClick={() => {
                if (detachedPanels) {
                  window.luna.togglePanel('status');
                  return;
                }
                setChatOpen(false);
                setStatusOpen((v) => !v);
              }}
              title="状态与引擎快切"
            >
              <Activity size={15} />
            </button>
            <button
              type="button"
              className={`luna-dock-btn ${detachedPanels && settingsOpen ? 'is-active' : ''}`}
              onClick={() => {
                if (detachedPanels) {
                  window.luna.openPanel('settings');
                  return;
                }
                setSettingsOpen(true);
              }}
              title="偏好设置"
            >
              <Settings size={15} />
            </button>
            <button
              type="button"
              className="luna-dock-btn"
              onClick={() => window.luna.hideWindow()}
              title="暂时收起到托盘"
            >
              <EyeOff size={15} />
            </button>
          </div>

          {!waitingForLayout && <PetCanvas
            beforeAction={beforeAction}
            loadFurniture={loadFurniture}
            onFurniture={setSceneArt}
            furniture={settings.furniture}
            onUsage={showUsage}
            onSayNow={sayNow}
            onQuickMenu={quickMenuEnabled ? setMenu : undefined}
            quiet={quiet}
            focusing={focusing}
            focusDisabled={blockFocus}
            focusBubble={bubbleVisible && bubbleKind.current === 'focus'}
            bubbleVisible={bubbleVisible}
            returnBubble={bubbleVisible && bubbleKind.current === 'return'}
            returnDisabled={blockReturn}
            mediaDisabled={entertainmentActive || settings.watchers.mediaEnabled !== true || desktopBusy || bubbleVisible || silenced}
            sceneDisabled={entertainmentActive || settings.watchers.foregroundEnabled !== true || desktopBusy || bubbleVisible || silenced}
            entertainment={{ ...session, settings: sceneSettings, lineDuration: aiPrefs.duration,
              busy: poseBlocked || isDragging || !!activeRequestId || !!motionLine || (bubbleVisible && !ownBubble),
              ownBubble, muted: silenced || settings.appearance.motionLines === false,
              userTitle: settings.persona.userTitle, tone: settings.persona.tone, inward: panelSide === 'left' ? -1 : 1 }}
            entertainmentLine={entertainmentLine}
            companionship={{ preferences: company, life, localTurn: onlineClock ? localTurn : undefined,
              speech: bubbleVisible && bubbleText && bubbleKind.current ? {
                serial: bubbleSerial.current, kind: bubbleKind.current, seconds: displayedSeconds.current, length: bubbleText.length,
              } : undefined,
              posture: framing === 'full' ? shownPosture : undefined,
              userTitle: settings.persona.userTitle, tone: settings.persona.tone, ownBubble: companionBubble,
              muted: silenced || settings.appearance.motionLines === false }}
            companionLine={companionLine}
            motionSource={motionSource}
            sheet={sheet}
            poseBlocked={poseBlocked}
            quotaBlocked={chatOpen || settingsOpen || edgePeek !== 'none' || isDragging}
            director={sheet && director}
            reactions={sheet && reactions}
            framing={framing}
            posture={posture}
            autoStretch={settings.appearance.autoStretch === true}
            autoTea={settings.appearance.autoTea === true}
            lifeIntervals={settings.appearance}
            onPostureChange={setShownPosture}
            motionHeight={height}
            closeHeight={closeHeight}
            activity={settings.appearance.activity}
            nightWindow={nightWindow}
            userTitle={settings.persona.userTitle}
            onMotionState={setMotionState}
            allowMotionLines={allowLines}
            onMotionLine={setMotionLine}
            asahiConfig={{ enabled: asahiEnabled, mode: asahiMode, alwaysCount: asahiAlwaysCount, count: activeSubagents, directingCount, hidden: edgePeek !== 'none' }}
            effectsConfig={{
              reactionEffects: settings.appearance.reactionEffects !== false,
              sakuraPetals: settings.appearance.sakuraPetals === true,
              softShimmer: settings.appearance.softShimmer === true,
            }}
            mood={background.locked ? 'idle' : mood}
            manifest={manifest}
            scale={scale}
            speaking={!background.locked && Boolean(activeRequestId && streamingText.length > 0)}
            edgePeek={edgePeek}
            edgePeekEnabled={settings.appearance.edgePeekEnabled}
            onInteract={handleInteract}
            onDoubleClick={() => {
              if (detachedPanels) {
                window.luna.togglePanel('chat');
                return;
              }
              setStatusOpen(false);
              setChatOpen((v) => !v);
            }}
            onEdgePeekChange={setEdgePeek}
            onHoverPetChange={trackPet}
            onDraggingChange={dragging => {
              if (dragging) movement.current++;
              setIsDragging(dragging);
            }}
            onSideCheck={() => void checkWindowSide(true)}
          />}
        </div>
      </div>

      {/* Settings Dialog (inline fallback when detached panels are off) */}
      {!detachedPanels && (
        <SettingsModal
          open={settingsOpen}
          initialBudget={initialBudget}
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => { setInitialBudget(false); setSettingsOpen(false); }}
        />
      )}
    </div>
  );
}
