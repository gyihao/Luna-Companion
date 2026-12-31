// SPDX-License-Identifier: MPL-2.0
import { useManor } from './components/Manor';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  type ChatMessage,
  type ChatSnapshot,
  type ChatStartedEvent,
  type ChatStreamEvent,
  type LunaSettings,
  type MotionState,
  type PanelKind,
  type PlatformStatusSnapshot,
  type ProviderKind,
  type WatcherEvent,
} from '../shared/types';
import { useChatPrivacy, type ChatPrivacy } from './components/useChatPrivacy';
import { MiniChat } from './components/MiniChat';
import { SettingsModal } from './components/SettingsModal';
import { StatusCard } from './components/StatusCard';

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
}

function DetachedChatPanel() {
  const [open, setOpen] = useState(true);
  const [settings, setSettings] = useState<LunaSettings>(DEFAULT_SETTINGS);
  const manor = useManor(settings.manor);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadId, setThreadId] = useState('');
  const [composerRevision, setComposerRevision] = useState(0);
  const [hasArchive, setHasArchive] = useState(false);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [pendingQuote, setPendingQuote] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [usingFallback, setUsingFallback] = useState(false);

  const threadRef = useRef('');
  const activeRequestIdRef = useRef<string | null>(null);

  const { temporary, mode, change } = useChatPrivacy(activeRequestIdRef, setMessages, setPendingImage,
    setStreamingText, setUsingFallback, setActiveRequestId);
  const adoptThread = useCallback((thread: ChatSnapshot) => {
    change(false);
    // The local timeline can keep the same id when the destination changes.
    // Retire its draft, pending quote and asynchronous attachment callbacks.
    setComposerRevision(revision => revision + 1);
    setPendingQuote(null);
    threadRef.current = thread.threadId;
    activeRequestIdRef.current = null;
    setThreadId(thread.threadId);
    setHasArchive(thread.hasArchive);
    setMessages(thread.messages);
    setPendingImage(null);
    setStreamingText('');
    setUsingFallback(false);
    setActiveRequestId(null);
  }, [change]);

  const handleClose = useCallback(() => {
    window.luna.closeSelfPanel();
  }, []);
  useEscapeClose(handleClose);

  useEffect(() => {
    let mounted = true;
    let visible = true, locked = false, ticket = 0, pending = false, refresh = false;
    const deactivate = () => {
      ticket++;
      pending = refresh = false;
      change(false);
      setOpen(false);
    };
    const ensureChat = async () => {
      if (!visible || locked || threadRef.current) return;
      if (pending) { refresh = true; return; }
      refresh = false;
      const request = ++ticket;
      pending = true;
      const boot = await window.luna.getPanelBootstrap('chat').catch(() => null);
      if (!mounted || ticket !== request) return;
      pending = false;
      if (threadRef.current) return;
      // Visibility can be restored while an earlier, redacted bootstrap is in flight.
      if (!boot || boot.panel !== 'chat' || !boot.open || !boot.history.threadId) {
        setOpen(false);
        if (refresh) void ensureChat();
        return;
      }
      setSettings(boot.settings);
      setOpen(true);
      adoptThread(boot.history);
      if (boot.pendingImage) setPendingImage(boot.pendingImage);
      if (boot.pendingQuote) setPendingQuote(boot.pendingQuote);
      if (boot.activeChat?.temporary) {
        void window.luna.abortChat(boot.activeChat.requestId).catch(() => {});
        return;
      }
      if (boot.activeChat && boot.activeChat.threadId === boot.history.threadId) {
        activeRequestIdRef.current = boot.activeChat.requestId;
        setActiveRequestId(boot.activeChat.requestId);
        setStreamingText(boot.activeChat.streamingText);
        setUsingFallback(boot.activeChat.usingFallback);
        setMessages((prev) =>
          prev.some((m) => m.id === boot.activeChat!.userMessage.id)
            ? prev
            : [...prev, boot.activeChat!.userMessage],
        );
      }
    };
    const reveal = () => {
      if (!visible || locked) return;
      setOpen(true);
      void ensureChat();
    };
    const onDisplay = () => {
      if (!document.hidden) reveal();
    };
    document.addEventListener('visibilitychange', onDisplay);
    const unsubs = [
      window.luna.onQuietChanged(snapshot => {
        const blocked = snapshot.locked || snapshot.suspended;
        if (blocked === locked) {
          if (!blocked && !threadRef.current) reveal();
          return;
        }
        locked = blocked;
        if (blocked) deactivate();
        else reveal();
      }),
      window.luna.onPanelVisibility((next) => {
        visible = next;
        if (!visible) deactivate();
        else reveal();
      }),
      window.luna.onPendingImage((img) => {
        if (visible && !locked && threadRef.current && !mode.current) setPendingImage(img);
      }),
      window.luna.onPendingQuote?.((quote) => {
        if (visible && !locked && threadRef.current) setPendingQuote(quote);
      }) ?? (() => {}),
      window.luna.onSettingsChanged(({ settings: next, thread }) => {
        setSettings(next);
        if (thread) {
          ticket++;
          pending = false;
          adoptThread(thread);
          if (!thread.threadId) void ensureChat();
        }
      }),
      window.luna.onChatStarted((evt: ChatStartedEvent) => {
        if (evt.threadId !== threadRef.current || !!evt.temporary !== mode.current ||
            (evt.temporary && evt.requestId !== activeRequestIdRef.current)) return;
        activeRequestIdRef.current = evt.requestId;
        setActiveRequestId(evt.requestId);
        setStreamingText('');
        setUsingFallback(false);
        const userMsgId = 'user-' + evt.requestId;
        setMessages((prev) =>
          prev.some((m) => m.id === userMsgId)
            ? prev
            : [
                ...prev,
                {
                  id: userMsgId,
                  temporary: evt.temporary,
                  role: 'user',
                  text: evt.text,
                  imageDataUrl: evt.imageDataUrl,
                  provider: evt.provider,
                  createdAt: evt.createdAt,
                },
              ],
        );
      }),
      window.luna.onChatStream((evt: ChatStreamEvent) => {
        if (evt.requestId !== activeRequestIdRef.current || !!evt.temporary !== mode.current) return;
        if (evt.type === 'fallback') {
          setStreamingText('');
          setUsingFallback(true);
          return;
        }
        if (evt.type === 'delta' && evt.delta) {
          setStreamingText((prev) => prev + evt.delta);
          return;
        }
        if (evt.type === 'done') {
          const finalText = evt.fullText ?? '';
          const finalMood = evt.mood ?? 'idle';
          setMessages((prev) => [
            ...prev,
            {
              id: `luna-${evt.requestId}`, temporary: evt.temporary,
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
          return;
        }
        if (evt.type === 'error') {
          setMessages((prev) => [
            ...prev,
            {
              id: `err-${evt.requestId}`, temporary: evt.temporary,
              role: 'assistant',
              text: evt.error || '连接似乎出现了一点小状况，请检查设置后再试一次。',
              mood: evt.cancelled ? 'idle' : 'annoyed',
              provider: evt.provider,
              createdAt: Date.now(),
              error: !evt.cancelled,
            },
          ]);
          setStreamingText('');
          activeRequestIdRef.current = null;
          setActiveRequestId(null);
        }
      }),
    ];
    void ensureChat();
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onDisplay);
      for (const unsub of unsubs) unsub();
    };
  }, [adoptThread, change, mode]);

  const handleSend = useCallback(
    (text: string, imageDataUrl?: string, privacy: ChatPrivacy = {}) => {
      if (!!privacy.temporary !== mode.current) return false;
      if (!threadId || threadRef.current !== threadId || activeRequestIdRef.current) return false;
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      activeRequestIdRef.current = requestId;
      setUsingFallback(false);
      setStreamingText('');
      setActiveRequestId(requestId);
      setMessages((prev) => [
        ...prev,
        {
          id: 'user-' + requestId, temporary: privacy.temporary,
          role: 'user',
          text,
          imageDataUrl,
          provider: settings.activeProvider,
          createdAt: Date.now(),
        },
      ]);
      void window.luna.sendChat({ requestId, threadId, text, imageDataUrl, ...privacy }).catch(() => {
        if (activeRequestIdRef.current !== requestId) return;
        activeRequestIdRef.current = null;
        setActiveRequestId(null);
        setStreamingText('');
        setMessages((prev) => [
          ...prev,
          {
            id: 'err-' + requestId, temporary: privacy.temporary,
            role: 'assistant',
            createdAt: Date.now(),
            text: '这次对话中断了，没有自动重发。',
            error: true,
          },
        ]);
      });
      return true;
    },
    [threadId, settings.activeProvider, mode],
  );

  const handleAbort = useCallback(() => {
    if (!activeRequestIdRef.current) return;
    void window.luna.abortChat(activeRequestIdRef.current);
  }, []);

  const handleClear = useCallback(async (forgetMemory: boolean) => {
    if (!threadId || activeRequestIdRef.current) return;
    const next = await window.luna.clearHistory(threadId, forgetMemory);
    if (threadRef.current === threadId) adoptThread(next);
  }, [threadId, adoptThread]);

  const handleCaptureScreen = useCallback(async (valid?: () => boolean) => {
    if (!threadId || activeRequestIdRef.current) return;
    const img = await window.luna.captureScreen();
    if (img && (valid?.() ?? true) && threadRef.current === threadId && !activeRequestIdRef.current) {
      setPendingImage(img);
    }
  }, [threadId]);

  return (
    <div className="luna-detached-shell" {...manor}>
      <MiniChat
        key={threadId + ':' + composerRevision}
        open={Boolean(threadId) && open}
        side="left"
        standalone
        hasArchive={hasArchive}
        usingFallback={usingFallback}
        compatUrl={settings.openaiCompat.baseUrl}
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
        onSend={handleSend}
        onAbort={handleAbort}
        guide={settings.guide}
        temporary={temporary}
        onTemporary={change}
        onClear={handleClear}
        onCaptureScreen={handleCaptureScreen}
        onOpenSettings={() => window.luna.openPanel('settings')}
        onClose={handleClose}
        onDragMove={(delta) => window.luna.movePanelBy(delta)}
        onDragEnd={() => window.luna.commitPanelPosition()}
      />
    </div>
  );
}

function DetachedStatusPanel() {
  const [open, setOpen] = useState(true);
  const [settings, setSettings] = useState<LunaSettings>(DEFAULT_SETTINGS);
  const manor = useManor(settings.manor);
  const [platformStatus, setPlatformStatus] = useState<PlatformStatusSnapshot | null>(null);
  const [recentEvents, setRecentEvents] = useState<WatcherEvent[]>([]);
  const [motionState, setMotionState] = useState<MotionState>('loading');

  const handleClose = useCallback(() => {
    window.luna.closeSelfPanel();
  }, []);
  useEscapeClose(handleClose);

  useEffect(() => {
    let mounted = true;
    void window.luna.getPanelBootstrap('status').then((boot) => {
      if (!mounted || boot.panel !== 'status') return;
      setOpen(boot.open);
      setSettings(boot.settings);
      setPlatformStatus(boot.platformStatus);
      setRecentEvents(boot.recentEvents);
      if (boot.motionState) setMotionState(boot.motionState);
    });

    const unsubs = [
      window.luna.onPanelVisibility((visible) => setOpen(visible)),
      window.luna.onSettingsChanged(({ settings: next }) => setSettings(next)),
      window.luna.onPlatformStatus((next) => setPlatformStatus(next)),
      window.luna.onMotionStateChanged((next) => setMotionState(next)),
      window.luna.onWatcherEvent((evt) => {
        setRecentEvents((prev) => [evt, ...prev].slice(0, 12));
      }),
    ];

    return () => {
      mounted = false;
      for (const unsub of unsubs) unsub();
    };
  }, []);

  const handleSwitchProvider = useCallback(async (kind: ProviderKind) => {
    await window.luna.saveSettings({ activeProvider: kind });
  }, []);

  return (
    <div className="luna-detached-shell" {...manor}>
      <StatusCard
        settings={settings}
        scheduleEnabled={settings.watchers.scheduleEnabled}
        focus={settings.watchers}
        key={settings.agyCli.binaryPath}
        open={open}
        side="left"
        standalone
        activeProvider={settings.activeProvider}
        platformStatus={platformStatus}
        motionState={motionState}
        recentEvents={recentEvents}
        onSwitchProvider={(kind) => void handleSwitchProvider(kind)}
        onOpenSettings={() => window.luna.openPanel('settings')}
        onClose={handleClose}
        onDragMove={(delta) => window.luna.movePanelBy(delta)}
        onDragEnd={() => window.luna.commitPanelPosition()}
      />
    </div>
  );
}

function DetachedSettingsPanel() {
  const [open, setOpen] = useState(true);
  const [settings, setSettings] = useState<LunaSettings>(DEFAULT_SETTINGS);
  const manor = useManor(settings.manor);
  const [openJournal, setOpenJournal] = useState(false);
  const [openBudget, setOpenBudget] = useState(false);
  const [journalUnread, setJournalUnread] = useState(false);

  const handleClose = useCallback(() => {
    window.luna.closeSelfPanel();
  }, []);
  useEscapeClose(handleClose);

  useEffect(() => {
    let mounted = true;
    void window.luna.getPanelBootstrap('settings').then((boot) => {
      if (!mounted || boot.panel !== 'settings') return;
      setOpen(boot.open);
      setSettings(boot.settings);
      if (boot.openJournal) setOpenJournal(true);
      if (boot.openBudget) setOpenBudget(true);
    });
    void window.luna.getJournalUnread?.().then((unread) => {
      if (mounted) setJournalUnread(Boolean(unread));
    }).catch(() => {});

    const unsubs = [
      window.luna.onPanelVisibility((visible) => setOpen(visible)),
      window.luna.onSettingsChanged(({ settings: next }) => setSettings(next)),
      window.luna.onOpenJournal?.(() => setOpenJournal(true)) ?? (() => {}),
      window.luna.onOpenBudget?.(() => setOpenBudget(true)) ?? (() => {}),
      window.luna.onJournalUnread?.((unread) => setJournalUnread(Boolean(unread))) ?? (() => {}),
    ];

    return () => {
      mounted = false;
      for (const unsub of unsubs) unsub();
    };
  }, []);

  const handleSave = useCallback(async (next: Partial<LunaSettings>) => {
    await window.luna.saveSettings(next);
  }, []);

  return (
    <div className="luna-detached-shell" {...manor}>
      <SettingsModal
        open={open}
        standalone
        settings={settings}
        initialJournal={openJournal}
        initialBudget={openBudget}
        onOpenBudgetConsumed={() => setOpenBudget(false)}
        journalUnread={journalUnread}
        onOpenJournalConsumed={() => setOpenJournal(false)}
        onSave={handleSave}
        onClose={handleClose}
        onDragMove={(delta) => window.luna.movePanelBy(delta)}
        onDragEnd={() => window.luna.commitPanelPosition()}
      />
    </div>
  );
}

export function DetachedPanelApp({ panel }: { panel: PanelKind }) {
  if (panel === 'chat') return <DetachedChatPanel />;
  if (panel === 'status') return <DetachedStatusPanel />;
  return <DetachedSettingsPanel />;
}
