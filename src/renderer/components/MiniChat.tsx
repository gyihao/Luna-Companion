// SPDX-License-Identifier: MPL-2.0
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  Camera,
  Check,
  Copy,
  History,
  ImagePlus,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { getAsahiUiAssets } from '../asahi-ui';
import type { ChatMessage, ProviderKind, WindowMoveDelta } from '../../shared/types';
import { MarkdownText } from './MarkdownText';
import type { ChatPrivacy } from './useChatPrivacy';
import { usePanelDrag } from './usePanelDrag';
import { RemarkList } from './RemarkList';
import { replyDraft } from '../../shared/remarks';
import { remarkTabs, type RemarkScope } from '../../shared/remark-storage';

interface MiniChatProps {
  open: boolean;
  side: 'left' | 'right';
  standalone?: boolean;
  messages: ChatMessage[];
  streamingText: string;
  isStreaming: boolean;
  activeProvider: ProviderKind;
  compatUrl: string;
  hasArchive: boolean;
  usingFallback: boolean;
  userTitle: string;
  pendingImage: string | null;
  onPendingImageChange: (dataUrl: string | null) => void;
  asahiChatAvatar?: boolean;
  pendingQuote?: string | null;
  onPendingQuoteConsumed?: () => void;
  guide?: import('../../shared/guide').Guide;
  temporary: boolean;
  onTemporary: (value: boolean) => void;
  onSend: (text: string, imageDataUrl?: string, privacy?: ChatPrivacy) => boolean;
  onAbort: () => void;
  onClear: (forgetMemory: boolean) => Promise<void>;
  onCaptureScreen: (valid?: () => boolean) => Promise<void>;
  onOpenSettings: () => void;
  onClose: () => void;
  onDragMove?: (delta: WindowMoveDelta) => void;
  onDragEnd?: () => void;
}

const PROVIDER_LABELS: Record<ProviderKind, string> = {
  offline: '离线陪伴',
  'gemini-api': 'Gemini API',
  'agy-cli': 'Antigravity 额度',
  'openai-compat': '兼容模型',
};

const QUICK_PROMPTS = [
  '今天过得怎么样，露娜？',
  '帮我看看屏幕上现在的内容',
  '有点累了，陪我聊两句吧',
];

function providerName(kind: ProviderKind, compatUrl: string): string {
  if (kind === 'openai-compat') {
    try { return new URL(compatUrl).host; } catch { /* use the generic label */ }
  }
  return PROVIDER_LABELS[kind];
}

export function MiniChat({
  open,
  side,
  standalone = false,
  messages: allMessages,
  guide,
  temporary,
  onTemporary,
  streamingText,
  isStreaming,
  activeProvider,
  compatUrl,
  hasArchive,
  usingFallback,
  userTitle,
  pendingImage,
  onPendingImageChange,
  asahiChatAvatar,
  pendingQuote,
  onPendingQuoteConsumed,
  onSend,
  onAbort,
  onClear,
  onCaptureScreen,
  onOpenSettings,
  onClose,
  onDragMove,
  onDragEnd,
}: MiniChatProps) {
  const [normalDraft, setNormalDraft] = useState('');
  const [privateDraft, setPrivateDraft] = useState('');
  const [noMemory, exempt] = useState(false);
  const [readMemory, consult] = useState(false);
  const [clearing, confirmClear] = useState(false);
  const [forget, setForget] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clearError, setClearError] = useState(false);
  const draft = temporary ? privateDraft : normalDraft;
  const setDraft = temporary ? setPrivateDraft : setNormalDraft;
  const messages = allMessages.filter(m => !!m.temporary === temporary);
  const epoch = useRef(0);
  const api = activeProvider === 'openai-compat' || activeProvider === 'gemini-api';
  const [remarks, setRemarks] = useState<RemarkScope | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [archive, setArchive] = useState<ChatMessage[] | null>(null);
  const [archiveError, setArchiveError] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const archiveRequest = useRef(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { dragging, dragHandlers } = usePanelDrag(open, onDragMove, onDragEnd);
  const asahiBust = asahiChatAvatar !== false ? getAsahiUiAssets().bust : undefined;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!pendingQuote?.trim()) return;
    setDraft((prev) => replyDraft(pendingQuote, prev));
    onPendingQuoteConsumed?.();
  }, [pendingQuote, onPendingQuoteConsumed, setDraft]);

  const handleCopyMessage = (id: string, text: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId((current) => (current === id ? null : current));
      copyTimerRef.current = null;
    }, 1400);
  };

  // Late clipboard, file and capture completions cannot cross modes.
  useEffect(() => {
    if (!temporary || !open) {
      setPrivateDraft('');
      consult(false);
    }
    if (!open) confirmClear(false);
    return () => { epoch.current++; };
  }, [open, temporary]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, allMessages, streamingText, archive, remarks, temporary]);

  useEffect(() => {
    if (open && !archive && !remarks) {
      const timer = window.setTimeout(() => textareaRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
  }, [open, archive, remarks]);

  const forced = !!guide?.temporary;
  const suspended = !!guide?.pauseAI && activeProvider !== 'offline';
  useEffect(() => {
    if (open && forced && !temporary && !isStreaming && activeProvider !== 'agy-cli') {
      archiveRequest.current++;
      setArchive(null);
      setRemarks(null);
      confirmClear(false);
      consult(false);
      onTemporary(true);
    }
  }, [open,forced,temporary,isStreaming,activeProvider,onTemporary]);
  const handleCaptureClick = useCallback(async () => {
    if (!open || capturing || isStreaming || clearing || (forced && !temporary)) return;
    setCapturing(true);
    try {
      const session = epoch.current;
      await onCaptureScreen(() => session === epoch.current);
    } finally {
      setCapturing(false);
    }
  }, [open, capturing, isStreaming, clearing, forced, temporary, onCaptureScreen]);

  useEffect(() => {
    if (!standalone || !open) return;
    return window.luna.onPetCapture?.(() => { void handleCaptureClick(); });
  }, [open, standalone, handleCaptureClick]);

  if (!open) return null;

  const changeMode = (next: boolean) => {
    epoch.current++;
    archiveRequest.current++;
    setArchive(null);
    setRemarks(null);
    confirmClear(false);
    consult(false);
    setPrivateDraft('');
    onTemporary(next);
  };

  const clear = async () => {
    setBusy(true);
    try { await onClear(forget); confirmClear(false); }
    catch { setClearError(true); }
    finally { setBusy(false); }
  };

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if (suspended || (forced && !temporary) || clearing || remarks || archive || (!trimmed && !pendingImage) || isStreaming || capturing) return;
    if (!onSend(trimmed, pendingImage ?? undefined, temporary
      ? { temporary: true, readMemory: !forced && !guide?.pauseShare && api && readMemory }
      : noMemory ? { noMemory: true } : {})) return;
    if (!temporary) exempt(false);
    setDraft('');
    onPendingImageChange(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !event.repeat) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        event.preventDefault();
        const file = item.getAsFile();
        if (!file) return;
        const session = epoch.current;
        const reader = new FileReader();
        reader.onload = () => {
          if (session === epoch.current && typeof reader.result === 'string') {
            onPendingImageChange(reader.result);
          }
        };
        reader.readAsDataURL(file);
        return;
      }
    }
  };

  const handlePasteClipboardClick = async () => {
    const session = epoch.current;
    const img = await window.luna.readClipboardImage();
    if (session === epoch.current && img) {
      onPendingImageChange(img);
    }
  };

  const toggleArchive = async () => {
    const request = ++archiveRequest.current;
    if (archive) {
      setArchive(null);
      return;
    }
    setArchiveError(false);
    try {
      const messages = await window.luna.getLegacyHistory();
      if (request === archiveRequest.current) setArchive(messages);
    } catch {
      if (request !== archiveRequest.current) return;
      setArchiveError(true);
      setArchive([]);
    }
  };

  const provider = providerName(activeProvider, compatUrl);
  return (
    <aside
      data-interactive="true"
      className={`luna-glass-panel luna-chat-panel side-${side} ${standalone ? 'is-standalone' : ''}`}
      aria-label="与露娜对话"
    >
      <header
        className={`luna-panel-header ${onDragMove ? 'luna-modal-drag-handle' : ''} ${dragging ? 'is-dragging' : ''}`}
        title={onDragMove ? '按住标题栏可拖动对话窗口' : undefined}
        {...dragHandlers}
      >
        <div className="luna-panel-title-group">
          <span className="luna-ruby-dot" />
          <div style={{ maxWidth: 214 }}>
            <div className="luna-panel-title">樱小路露娜</div>
            <div className="luna-panel-subtitle"
              style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={archive ? undefined : provider}>
              {archive ? '旧记录 · 仅在本机查看' : provider + ' · 称呼「' + (userTitle || '你') + '」'}
            </div>
          </div>
        </div>
        <div className="luna-panel-actions">
          {hasArchive && !remarks && !temporary && (
            <button type="button" className="luna-icon-btn" onClick={toggleArchive}
              disabled={isStreaming || clearing} aria-pressed={Boolean(archive)}
              title={archive ? '返回当前对话' : '查看旧版记录（只读）'}>
              <History size={14} />
            </button>
          )}
          {!remarks && !temporary && <button
            type="button"
            className="luna-icon-btn"
            onClick={() => { confirmClear(!clearing); setForget(false); setClearError(false); }}
            title="清空当前对话记录"
            disabled={Boolean(archive) || isStreaming || busy || messages.length === 0}
          >
            <Trash2 size={14} />
          </button>}
          <button
            type="button"
            className="luna-icon-btn"
            onClick={onOpenSettings}
            title="偏好与引擎设置"
          >
            <Settings size={14} />
          </button>
          <button
            type="button"
            className="luna-icon-btn"
            onClick={onClose}
            title="收起对话窗"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      <nav className="luna-remark-tabs" aria-label="切换对话内容">
        <button type="button" aria-pressed={!remarks && !temporary} disabled={busy || forced}
          onClick={() => temporary ? changeMode(false) : setRemarks(null)}>聊天</button>
        {(['ai', 'local'] as const).map(scope => (
          <button key={scope} type="button" data-scope={scope} aria-pressed={remarks === scope}
            disabled={temporary || clearing}
            onClick={() => { archiveRequest.current++; setArchive(null); setRemarks(scope); }}>{remarkTabs[scope]}</button>
        ))}
        <button type="button" className="luna-private-mode" aria-pressed={temporary}
          disabled={forced || !temporary && (activeProvider === 'agy-cli' || isStreaming || capturing || clearing || !!pendingImage)}
          title={activeProvider === 'agy-cli' ? 'Antigravity 暂不支持临时聊天' : pendingImage && !temporary ? '请先移除待发送的图片' : undefined}
          onClick={() => changeMode(!temporary)}>{forced ? '临时陪伴' : temporary ? '退出临时聊天' :
            activeProvider === 'agy-cli' ? '临时聊天需 API 或离线' : '临时聊天'}</button>
      </nav>
      {clearing && <section className="luna-chat-notice" role="group" aria-label="确认清空聊天">
        <strong>清空当前聊天和附图？</strong>
        {standalone && <label><input type="checkbox" checked={forget} disabled={busy}
          onChange={e => setForget(e.target.checked)} />一并忘记这段聊天形成的共同记忆</label>}
        <div className="luna-remark-numbers">
          <button type="button" className="luna-mini-link-btn" disabled={busy} onClick={() => confirmClear(false)}>取消</button>
          <button type="button" className="luna-mini-link-btn" disabled={busy} onClick={clear}>
            {forget ? '确认清空并遗忘' : '只清空聊天'}
          </button>
        </div>
        {clearError && <span role="alert">未能完成清理，请重新打开对话窗核对。</span>}
      </section>}
      {(forced || suspended) && <section className="luna-chat-notice">
        {suspended ? '在线 AI 已暂停。' : forced && activeProvider==='agy-cli' ? '当前引擎不支持临时聊天，已暂停发送。' : '临时陪伴中。'}请在设置的「资料权限」恢复。
      </section>}
      {temporary && <section className="luna-chat-notice">
        <span>{api ? '每轮独立。当前模型会收到本轮消息、附图和人设称呼，服务商可能保留内容。' : '离线时仅用本地台词回应。'}
          露娜不保存临时聊天，不写入记忆或日记。退出或收窗即清除。</span>
        {api && !forced && !guide?.pauseShare && <label><input type="checkbox" checked={readMemory} disabled={isStreaming}
          onChange={e => consult(e.target.checked)} />允许本次临时聊天读取已授权的共同记忆</label>}
      </section>}
      {remarks ? <RemarkList key={remarks} scope={remarks} reply={text => {
        setDraft(previous => replyDraft(text, previous));
        setRemarks(null);
      }} /> : <>
      <div ref={listRef} className="luna-chat-messages">
        {!archive && !temporary && messages.length >= 60 && (
          <div className="luna-history-cap-hint">当前保留最近 {messages.length} 条对话</div>
        )}
        {archive?.length === 0 && <p className="luna-empty-desc">
          {archiveError ? '暂时无法读取旧记录。' : '暂无旧记录。'}
        </p>}
        {temporary && !messages.length && !isStreaming &&
          <div className="luna-chat-empty"><p className="luna-empty-title">这几句话，就留在此刻吧。</p></div>}
        {!temporary && !archive && messages.length === 0 && !isStreaming && (
          <div className="luna-chat-empty">
            <Sparkles size={20} className="luna-empty-icon" />
            <p className="luna-empty-title">樱屋敷的红茶正温热着呢</p>
            <p className="luna-empty-desc">
              {activeProvider === 'offline'
                ? '离线时用本地台词回应，不会分析图片。'
                : '点下面的短句可以先改写。发送后才会调用所选服务。'}
            </p>
            <div className="luna-quick-prompts">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="luna-chip-btn"
                  onClick={() => {
                    setDraft(prompt);
                    textareaRef.current?.focus();
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {(archive ?? messages).map((msg) => (
          <div
            key={msg.id}
            className={`luna-msg-row ${msg.role === 'user' ? 'is-user' : 'is-luna'} ${
              msg.error ? 'is-error' : ''
            }`}
          >
            <div className="luna-msg-bubble">
              {msg.fallbackUsed && <div className="luna-panel-subtitle">{msg.provider === 'offline' ? '连接未完成 · 离线回应' : '备用模型回应'}</div>}
              {msg.imageDataUrl?.startsWith('data:image/') && (
                <img
                  src={msg.imageDataUrl}
                  alt="发送的图片"
                  className="luna-msg-image"
                />
              )}
              {msg.role === 'assistant' ? (
                <MarkdownText text={msg.text} />
              ) : (
                <div className="luna-user-text">{msg.text || '（已附上图片）'}</div>
              )}
              {msg.text && (
                <button
                  type="button"
                  className={`luna-msg-copy ${copiedId === msg.id ? 'is-copied' : ''}`}
                  title="复制内容"
                  aria-label="复制内容"
                  onClick={() => handleCopyMessage(msg.id, msg.text)}
                >
                  {copiedId === msg.id ? (
                    <>
                      <Check size={11} aria-hidden="true" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
            {msg.role === 'user' && asahiBust && (
              <img
                src={asahiBust}
                alt=""
                aria-hidden="true"
                className="luna-asahi-avatar"
                draggable={false}
              />
            )}
          </div>
        ))}

        {!archive && isStreaming && (
          <div className="luna-msg-row is-luna">
            <div className="luna-msg-bubble is-streaming">
              {usingFallback && <div className="luna-panel-subtitle">正在尝试备用回应</div>}
              {streamingText ? (
                <MarkdownText text={streamingText} />
              ) : (
                <div className="luna-typing-dots" aria-label="露娜正在思考">
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {clearing ? null : archive ? (
        <footer className="luna-chat-composer">
          <button type="button" className="luna-chip-btn" onClick={toggleArchive}>返回当前对话</button>
        </footer>
      ) : (
      <footer className="luna-chat-composer">
        {!temporary && <label className="luna-skip-memory">
          <input type="checkbox" disabled={isStreaming} checked={noMemory}
            onChange={e => exempt(e.target.checked)} />这次不记入共同记忆
          <span>仍保留聊天记录</span>
        </label>}
        {pendingImage && (
          <div className="luna-attachment-bar">
            <img src={pendingImage} alt="待发送图片" className="luna-attachment-thumb" />
            <span className="luna-attachment-label">仅本次附图</span>
            <button
              type="button"
              className="luna-icon-btn subtle"
              onClick={() => onPendingImageChange(null)}
              title="移除图片"
            >
              <X size={13} />
            </button>
          </div>
        )}

        <div className="luna-input-shell">
          <textarea
            key={temporary ? 'temporary' : 'ordinary'}
            autoComplete="off"
            ref={textareaRef}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={temporary ? '临时聊天 · 每轮独立…' : '和露娜说点什么…（Enter 发送，Ctrl+V 可直接贴图）'}
            className="luna-textarea"
          />
          <div className="luna-composer-toolbar">
            <div className="luna-composer-tools">
              <button
                type="button"
                className="luna-tool-btn"
                onClick={handleCaptureClick}
                disabled={capturing || isStreaming}
                title="截取当前屏幕给露娜看"
              >
                <Camera size={14} />
                <span>{capturing ? '截屏中…' : '截屏'}</span>
              </button>
              <button
                type="button"
                className="luna-tool-btn"
                onClick={handlePasteClipboardClick}
                disabled={isStreaming}
                title="读取剪贴板里的图片"
              >
                <ImagePlus size={14} />
                <span>贴图</span>
              </button>
            </div>

            {isStreaming ? (
              <button
                type="button"
                className="luna-send-btn is-stop"
                onClick={onAbort}
                title="停止回复"
              >
                <Square size={12} />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                className="luna-send-btn"
                onClick={handleSubmit}
                disabled={suspended || (forced && !temporary) || capturing || (!draft.trim() && !pendingImage)}
              >
                <Send size={13} />
                <span>发送</span>
              </button>
            )}
          </div>
        </div>
      </footer>
      )}
      </>}
    </aside>
  );
}
