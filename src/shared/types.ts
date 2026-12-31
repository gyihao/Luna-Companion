// SPDX-License-Identifier: MPL-2.0
import { exampleBuild } from './public-repository.mjs';
import { defaultBudget, type ApiBudget, type ApiUsage, type Tokens, type UsageLedgerSummary } from './api-budget';
import { defaultChatContext, type ChatContextOptions, type ChatPetEvent } from './chat-context';
import { defaultManor, type Manor } from './manor';
import { lifeDefaults, type LifeIntervals } from './life-intervals';
import { defaultCompanionship, type CompanionshipPreferences } from './companionship';
import { defaultAutonomy, type AutonomyPreferences } from './autonomy';
import { normalizeFurniture, type FurnitureSettings } from './furniture';
import { defaultEntertainment, type EntertainmentPreferences, type EntertainmentSession } from './entertainment';
import { defaultRemarks, type Remark, type RemarkInput, type RemarkPreferences, type RemarkScene } from './remarks';
import type { ReactionChoice } from './reaction-cues';
import { normalizeFocusPreferences, type FocusAction, type FocusPreferences, type FocusSnapshot, type FocusUpdate } from './focus-timer';
import type { ScheduleCommand, ScheduleCue, ScheduleResult } from './schedule';

export type MoodId =
  | 'idle'
  | 'smug'
  | 'blush'
  | 'annoyed'
  | 'thinking'
  | 'surprised'
  | 'sleepy';

export type AuxSpriteId = 'idle_blink' | 'idle_talk';
export type SpriteSlot = MoodId | AuxSpriteId;

export const REQUIRED_MOODS: readonly MoodId[] = [
  'idle',
  'smug',
  'blush',
  'annoyed',
  'thinking',
  'surprised',
  'sleepy',
] as const;

export const ALL_SPRITE_SLOTS: readonly SpriteSlot[] = [
  ...REQUIRED_MOODS,
  'idle_blink',
  'idle_talk',
] as const;

export type ProviderKind = 'gemini-api' | 'agy-cli' | 'openai-compat' | 'offline';

export interface ModelChoice {
  id: string;
  label: string;
}

export interface ModelCatalog {
  models: ModelChoice[];
  detail: string;
}

export type PersonaTone = 'balanced-warm' | 'classic-tsundere' | 'gentle-companion';

export type OpenAIPresetId = 'deepseek' | 'openai' | 'ollama' | 'lmstudio' | 'custom';

export interface ChatMessage {
  temporary?: boolean;
  localOnly?: boolean;
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageDataUrl?: string;
  mood?: MoodId;
  provider?: ProviderKind;
  createdAt: number;
  error?: boolean;
  fallbackUsed?: boolean;
}

export interface ChatSnapshot {
  threadId: string;
  messages: ChatMessage[];
  hasArchive: boolean;
}

export interface ChatRequest {
  messages: Array<{
    role: 'user' | 'assistant';
    text: string;
    imageDataUrl?: string;
  }>;
  systemPrompt: string;
  model?: string;
  sessionId?: string;
}

export interface ChatProviderResult {
  estimatedOutput?: number;
  usage?: Tokens;
  fullText: string;
  reaction?: ReactionChoice;
  mood?: MoodId;
  sessionId?: string;
}

export interface ChatProvider {
  readonly kind: ProviderKind;
  sendStream(
    req: ChatRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
    onMood?: (mood: MoodId) => void,
  ): Promise<ChatProviderResult>;
  checkHealth(): Promise<{ ok: boolean; detail: string }>;
}

export interface QuietAppRule {
  exe: string;
  mode: 'quiet' | 'hide';
}

export const AWAY_MINUTES = [5, 10, 15, 30] as const;
export function normalizeAwayMinutes(value: unknown): number {
  return AWAY_MINUTES.find(minutes => value === minutes) ?? 10;
}

// Only the pet window needs the live system state. Never persist it with preferences.
export interface QuietSnapshot {
  revision: number;
  manual: boolean;
  locked: boolean;
  suspended: boolean;
  foreground?: QuietAppRule['mode'];
  away?: boolean;
}

// A return is a one-shot edge. Startup and reconnection read only QuietSnapshot.
export type ReturnKind = 'short' | 'long';
export type QuietChange = QuietSnapshot & { returned?: ReturnKind };

// Transient, pet-only cue. There is no media snapshot or playback history.
export type MediaCue = { seq: number; listen: boolean; issuedAt: number };

export const APP_SCENES = ['coding', 'drawing', 'writing', 'reading'] as const;
export type AppScene = typeof APP_SCENES[number];
export type SceneCue = { seq: number; scene: AppScene | null; issuedAt: number };

export type WatcherSource =
  | 'antigravity'
  | 'codex'
  | 'clock-care'
  | 'win-notify'
  | 'system'
  | (string & {});

export type PlatformRunState = 'running' | 'waiting' | 'idle' | 'error' | 'offline';

/** Opaque, watcher-local round key. No prompts or session paths cross IPC. */
export interface PlatformTask {
  id: string;
  state: 'running' | 'waiting' | 'done' | 'cancel' | 'error' | 'unknown';
  waitingKind?: 'approval' | 'quiet' | 'cancelling';
}

export type WatcherPulse =
  | { kind: 'subagent_done'; parentId: string; workedSeconds: number }
  | { kind: 'compact' | 'tool_errors' | 'recovered' | 'phase'; parentId: string };
export type QuotaBand = 'ample' | 'falling' | 'low' | 'empty';
export type QuotaCue = { kind: 'quota'; band: QuotaBand; strong: boolean };
export type WorkCue = Exclude<WatcherPulse, { kind: 'subagent_done' }> | QuotaCue;
export type PlatformPulse = (WatcherPulse | QuotaCue) & { seq: number };

/** One sequence across both watchers. parentId includes the codex/ or antigravity/ prefix. */
export type SubagentCompletion = {
  seq: number;
  parentId: string;
  outcome: 'done' | 'error' | 'cancel' | 'unknown';
  workedSeconds: number;
  live: boolean;
};

export interface WorkEvent {
  id: string;
  /** First event under the same instruction. Display continuity only. */
  continues?: number;
  seq: number;
  at: number;
  kind: 'prompt' | 'step' | 'done' | 'error' | 'cancel';
}
export type WorkSource = 'codex' | 'antigravity';
export interface WorkTicket { source: WorkSource; seq: number }
export interface WorkReport {
  received: number;
  attempted: number;
  generated: number;
  displayed: number;
  trigger: string;
  reason: string;
  coverage?: string;
  latencyMs?: number;
  preview?: { goal?: string; step?: string };
  model?: string;
}

export interface PlatformStatusItem {
  /** A sequence number and anonymous task id only. Text remains in the watcher. */
  workEvent?: WorkEvent;
  connected: boolean;
  state: PlatformRunState;
  title: string;
  detail: string;
  updatedAt: number;
  tasks?: PlatformTask[];
  /** Verified active children only. Ordinary concurrent tasks stay in tasks. */
  activeSubagents?: number;
}

export interface PlatformStatusSnapshot {
  revision?: number;
  codex: PlatformStatusItem;
  antigravity: PlatformStatusItem;
  subagentCompletion?: SubagentCompletion;
  pulseSeq?: number;
  pulses?: PlatformPulse[];
}

export interface WatcherEvent {
  source: WatcherSource;
  status: 'running' | 'waiting' | 'idle' | 'error' | 'notice';
  title: string;
  summary?: string;
  moodHint?: MoodId;
  bubbleText?: string;
  priority: 'low' | 'normal' | 'high';
  timestamp: number;
}

import type { GeminiThinkingLevel } from './gemini-thinking';
export { geminiThinkingLevels, type GeminiThinkingLevel } from './gemini-thinking';

export type Framing = 'close' | 'full';
export type Posture = 'stand' | 'sit' | 'cross';
export function normalizePosture(value: unknown): Posture {
  return value === 'sit' || value === 'cross' ? value : 'stand';
}

export interface LunaSettings {
  /** Only present in the public draft while a lost retention policy needs explicit confirmation. */
  remarkRetentionPending?: boolean;
  guide?: import('./guide').Guide;
  furniture: FurnitureSettings;
  autoBackup: boolean;
  autonomy: AutonomyPreferences;
  journal: import('./journal').JournalPreferences;
  engines?: import('./engines').EngineSettings;
  memoryPolicy?: import('./memory-policy').MemoryPolicy;
  chatContext: ChatContextOptions;
  activeProvider: ProviderKind;
  fallbackToOffline: boolean;
  gemini: {
    apiKey: string;
    hasApiKey?: boolean;
    apiKeyLocked?: boolean;
    model: string;
    thinkingLevel?: GeminiThinkingLevel;
  };
  agyCli: {
    binaryPath: string;
    model: string;
  };
  openaiCompat: {
    preset: OpenAIPresetId;
    baseUrl: string;
    apiKey: string;
    hasApiKey?: boolean;
    apiKeyLocked?: boolean;
    model: string;
  };
  persona: {
    userTitle: string;
    tone: PersonaTone;
    customPrompt: string;
  };
  appearance: Partial<LifeIntervals> & {
    framing?: Framing;
    posture?: Posture;
    autoStretch?: boolean;
    autoTea?: boolean;
    // Legacy profiles used petScale for both crops. Keep it for the close-up.
    petScale: number;
    fullScale?: number;
    windowPosition?: { x: number; y: number; side?: PanelSide; width?: number; height?: number };
    activity?: 'quiet' | 'natural' | 'lively';
    motionLines?: boolean;
    asahiEnabled?: boolean;
    asahiMode?: AsahiMode;
    asahiAlwaysCount?: number;
    asahiChatAvatar?: boolean;
    miniTimerWidget?: boolean;
  /** 独立拖出番茄钟浮窗的桌面坐标；null/undefined 表示跟随露娜 */
  miniTimerPinned?: { x: number; y: number } | null;
  /** Windows 开机自动启动（仅便携版/正式安装包生效） */
  autoStart?: boolean;
    reactionEffects?: boolean;
    sakuraPetals?: boolean;
    softShimmer?: boolean;
    effectsModeVersion?: number;
    alwaysOnTop: boolean;
    edgePeekEnabled: boolean;
    idleChatterMinutes: number;
    idleChatterHourlyLimit: number;
    readingChatterMinutes: number;
    readingChatterLimit: number;
    globalHotkey: string;
  };
  manor: Manor;
  entertainment: EntertainmentPreferences;
  companionship: CompanionshipPreferences;
  remarks: RemarkPreferences;
  apiBudget: ApiBudget;
  watchers: FocusPreferences & {
    scheduleEnabled: boolean;
    quietMode: boolean;
    lockQuietEnabled: boolean;
    fullscreenQuietEnabled: boolean;
    appQuietEnabled: boolean;
    quietApps: QuietAppRule[];
    awayEnabled: boolean;
    awayMinutes: number;
    mediaEnabled: boolean;
    foregroundEnabled: boolean;
    windowTitleEnabled: boolean;
    privateApps: string[];
    clockCareEnabled: boolean;
    lateNightHour: number;
    lateNightStart?: string;
    lateNightEnd?: string;
    lateNightIntervalMinutes?: number;
    breakReminderMinutes: number;
    quietScheduleEnabled?: boolean;
    quietScheduleStart?: string;
    quietScheduleEnd?: string;
    codexEnabled: boolean;
    antigravityEnabled: boolean;
    bridgePort: number;
    announceTaskBubbles: boolean;
  };
}

export const OPENAI_PRESETS: Record<
  Exclude<OpenAIPresetId, 'custom'>,
  { label: string; baseUrl: string; defaultModel: string; needsKey: boolean }
> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    needsKey: true,
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsKey: true,
  },
  ollama: {
    label: '本地 Ollama（按需调用）',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    needsKey: false,
  },
  lmstudio: {
    label: '本地 LM Studio（按需调用）',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    needsKey: false,
  },
};

export const defaultBridgePort = exampleBuild ? 17422 : 17421;

export const DEFAULT_SETTINGS: LunaSettings = {
  furniture: normalizeFurniture(),
  autoBackup: false,
  autonomy: defaultAutonomy,
  journal: { diary: false, essay: false },
  chatContext: defaultChatContext,
  manor: defaultManor,
  entertainment: defaultEntertainment,
  companionship: defaultCompanionship,
  remarks: defaultRemarks,
  apiBudget: defaultBudget,
  activeProvider: 'offline',
  fallbackToOffline: true,
  gemini: {
    apiKey: '',
    model: 'gemini-helium',
  },
  agyCli: {
    binaryPath: '',
    model: '',
  },
  openaiCompat: {
    preset: 'deepseek',
    baseUrl: OPENAI_PRESETS.deepseek.baseUrl,
    apiKey: '',
    model: OPENAI_PRESETS.deepseek.defaultModel,
  },
  persona: {
    userTitle: '朝日',
    tone: 'balanced-warm',
    customPrompt: '',
  },
  appearance: {
    framing: 'close',
    posture: 'stand',
    autoStretch: false,
    autoTea: false,
    ...lifeDefaults,
    petScale: 1.0,
    activity: 'natural',
    motionLines: true,
    asahiEnabled: true,
    asahiMode: 'work',
    asahiAlwaysCount: 1,
    asahiChatAvatar: true,
    miniTimerWidget: true,
    reactionEffects: true,
    sakuraPetals: false,
    softShimmer: false,
    effectsModeVersion: 2,
    alwaysOnTop: true,
    edgePeekEnabled: false,
    idleChatterMinutes: 15,
    idleChatterHourlyLimit: 4,
    readingChatterMinutes: 5,
    readingChatterLimit: 1,
    globalHotkey: exampleBuild ? '' : 'Alt+L',
  },
  watchers: {
    ...normalizeFocusPreferences(),
    scheduleEnabled: false,
    quietMode: false,
    lockQuietEnabled: true,
    fullscreenQuietEnabled: true,
    appQuietEnabled: false,
    quietApps: [],
    awayEnabled: true,
    awayMinutes: 10,
    mediaEnabled: false,
    foregroundEnabled: false,
    windowTitleEnabled: false,
    privateApps: [],
    clockCareEnabled: true,
    lateNightHour: 23,
    lateNightStart: '23:00',
    lateNightEnd: '05:00',
    lateNightIntervalMinutes: 45,
    breakReminderMinutes: 60,
    quietScheduleEnabled: false,
    quietScheduleStart: '01:00',
    quietScheduleEnd: '07:00',
    codexEnabled: false,
    antigravityEnabled: false,
    bridgePort: defaultBridgePort,
    announceTaskBubbles: true,
  },
};

export interface SpriteAssetInfo {
  slot: SpriteSlot;
  exists: boolean;
  url?: string;
  updatedAt?: number;
}

export type SpriteManifest = Record<SpriteSlot, SpriteAssetInfo>;

export interface AgyUsageSummary {
  available: boolean;
  summaryText: string;
  remainingFraction?: number;
  limits?: Array<{ group: string; window: string; remaining: string; resetAt?: number; remainingFraction?: number }>;
  updatedAt: number;
}

export interface ChatSendPayload {
  temporary?: boolean;
  readMemory?: boolean;
  noMemory?: boolean;
  requestId: string;
  threadId: string;
  text: string;
  imageDataUrl?: string;
}

export interface ChatStreamEvent {
  temporary?: boolean;
  requestId: string;
  type: 'mood' | 'delta' | 'fallback' | 'done' | 'error';
  /** One-shot UI hint on successful completion only. Never persisted as chat history. */
  reaction?: ReactionChoice;
  cancelled?: boolean;
  mood?: MoodId;
  delta?: string;
  fullText?: string;
  provider?: ProviderKind;
  fallbackUsed?: boolean;
  error?: string;
}

export interface WindowMoveDelta {
  dx: number;
  dy: number;
  /** Initial grab point in client coordinates, only on the pet's first move. */
  grab?: { x: number; y: number };
  /** Screen position of this input event in logical pixels, including the release. */
  cursor?: { x: number; y: number };
}

export interface WindowBoundsInfo {
  x: number;
  y: number;
  width: number;
  height: number;
  workArea: { x: number; y: number; width: number; height: number };
}

export type AsahiMode = 'smart' | 'off' | 'work' | 'always';
export interface AsahiTossStart {
  tossId: number;
  slot: number;
  screenX: number;
  screenY: number;
  scale: number;
  face: 'focus' | 'effort' | 'happy' | 'blink' | 'dizzy' | 'grab';
  returnX: number;
  returnY: number;
}
export interface AsahiTossDone {
  tossId: number;
  slot: number;
  landed: boolean;
  dizzy: boolean;
  returnX: number;
  returnY: number;
}
export type AsahiTossMessage =
  | ({ type: 'start'; at: number } & AsahiTossStart)
  | { type: 'move'; screenX: number; screenY: number; at: number }
  | { type: 'release'; at: number }
  | { type: 'target'; returnX: number; returnY: number }
  | { type: 'cancel' };

export type PanelSide = 'left' | 'right';
export type PetShortcut = import('./pet-actions').MenuAction | 'schedule' | 'chat' | 'settings' | 'talk' | 'tea' | 'music' | 'video' | 'auto' |
  'usage' | 'hide-hour' | 'toggle-lines' | 'toggle-ai' | 'close' | 'stand' | 'sit' | 'cross' |
  'journal' | 'toggle-quiet' | 'asahi:smart' | 'asahi:off' | 'asahi:work' | 'asahi:always';
export type PanelKind = 'chat' | 'status' | 'settings';
export type PanelVisibility = Record<PanelKind, boolean>;
export type MotionState = 'loading' | 'idle' | 'working' | 'ending' | 'fallback';

export interface ChatStartedEvent {
  temporary?: boolean;
  requestId: string;
  threadId: string;
  text: string;
  imageDataUrl?: string;
  provider: ProviderKind;
  createdAt: number;
}

export interface ActiveChatSnapshot {
  temporary?: boolean;
  requestId: string;
  threadId: string;
  provider: ProviderKind;
  userMessage: ChatMessage;
  streamingText: string;
  usingFallback: boolean;
  mood: MoodId;
}

export type PanelBootstrap = {
  open: boolean;
  settings: LunaSettings;
} & ({
  panel: 'chat';
  history: ChatSnapshot;
  pendingImage: string | null;
  pendingQuote?: string | null;
  activeChat: ActiveChatSnapshot | null;
} | {
  panel: 'status';
  platformStatus: PlatformStatusSnapshot;
  recentEvents: WatcherEvent[];
  motionState?: MotionState;
} | {
  panel: 'settings';
  openJournal?: boolean;
  openBudget?: boolean;
});

export interface LunaBridgeAPI {
  releaseInfo?: () => Promise<import('./release').ReleaseInfo>;
  copyReleaseInfo?: () => Promise<void>;
  checkRelease?: () => Promise<import('./release').UpdateResult>;
  openProjectPage?: (page:import('./release').ProjectPage) => Promise<void>;
  gameChoices: (source: import('./entertainment').GameChoiceSource) => Promise<import('./entertainment').GameEntry[]>;
  getSettings: () => Promise<LunaSettings>;
  getQuiet: () => Promise<QuietSnapshot>;
  onQuietChanged: (cb: (snapshot: QuietChange) => void) => () => void;
  getEntertainment: () => Promise<EntertainmentSession>;
  onEntertainment: (cb: (value: EntertainmentSession) => void) => () => void;
  onMediaCue: (cb: (cue: MediaCue) => void) => () => void;
  onSceneCue: (cb: (cue: SceneCue) => void) => () => void;
  getFocusTimer: () => Promise<FocusSnapshot>;
  controlFocus: (action: FocusAction, revision: number) => Promise<FocusSnapshot>;
  setTimerPinned?: (pos: { x: number; y: number } | null) => Promise<void>;
  getTimerTheme?: () => Promise<Manor['theme']>;
  onTimerTheme?: (cb: (theme: Manor['theme']) => void) => () => void;
  onScheduleCleared?: (cb: (revision: number) => void) => () => void;
  onFocusChanged: (cb: (update: FocusUpdate) => void) => () => void;
  getSchedule: (details: boolean) => Promise<ScheduleResult>;
  changeSchedule: (command: ScheduleCommand, revision: number) => Promise<ScheduleResult>;
  onScheduleChanged: (cb: (revision: number) => void) => () => void;
  onScheduleCue: (cb: (cue: ScheduleCue) => void) => () => void;
  saveSettings: (patch: Partial<LunaSettings>) => Promise<LunaSettings>;
  getHistory: () => Promise<ChatSnapshot>;
  getApiUsage: () => Promise<ApiUsage>;
  getApiLedger?: () => Promise<UsageLedgerSummary>;
  shareTaskHint: (text: string, id: string) => Promise<boolean>;
  getRemarks: () => Promise<{ entries: Remark[]; saving: boolean; savingAI: boolean }>;
  clearRemarks: (scope: 'local' | 'ai') => Promise<void>;
  recordRemark: (entry: RemarkInput) => void;
  generateRemark: (scene: RemarkScene | 'manual', ticket?: WorkTicket) => Promise<string | null>;
  getWorkReport: (preview: boolean) => Promise<WorkReport>;
  workSkipped: (ticket: WorkTicket, reason: string) => void;
  onRemarksChanged: (cb: () => void) => () => void;
  getLegacyHistory: () => Promise<ChatMessage[]>;
  clearHistory: (threadId: string, forgetMemory?: boolean) => Promise<ChatSnapshot>;
  memories: (action: import('./memory-actions').MemoryAction) => Promise<import('./memory-actions').MemoryView[]>;
  journal: (action: import('./journal').JournalAction) => Promise<import('./journal').JournalView>;
  onJournalChanged: (cb: () => void) => () => void;
  onLifeCue: (cb: (cue: import('./life-cue').LifeCue | null) => void) => () => void;
  archive: (action: import('./archive').ArchiveAction) => Promise<import('./archive').ArchiveResult>;
  sendChat: (payload: ChatSendPayload) => Promise<void>;
  abortChat: (requestId: string) => Promise<void>;
  checkProviderHealth: (draft: LunaSettings) => Promise<{ ok: boolean; detail: string }>;
  listModels: (draft: LunaSettings) => Promise<ModelCatalog>;
  getAgyUsage: () => Promise<AgyUsageSummary>;
  getPlatformStatus: () => Promise<PlatformStatusSnapshot>;
  getSpriteManifest: () => Promise<SpriteManifest>;
  openBridgePluginFolder: () => Promise<void>;
  captureScreen: () => Promise<string | null>;
  requestPetCapture?: () => Promise<boolean>;
  onPetCapture?: (cb: () => void) => () => void;
  readClipboardImage: () => Promise<string | null>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  moveWindowBy: (delta: WindowMoveDelta) => void;
  getWindowBounds: () => Promise<WindowBoundsInfo>;
  finishWindowDrag?: () => Promise<WindowBoundsInfo>;
  onStageBounds?: (cb: (bounds: WindowBoundsInfo) => void) => () => void;
  setWindowPosition: (x: number, y: number) => void;
  hideWindow: () => void;
  quitApp: () => void;
  onChatStream: (cb: (event: ChatStreamEvent) => void) => () => void;
  onWatcherEvent: (cb: (event: WatcherEvent) => void) => () => void;
  onPlatformStatus: (cb: (snapshot: PlatformStatusSnapshot) => void) => () => void;
  setPanelSide: (side: PanelSide) => void;
  openPetMenu: (busy: boolean, side: PanelSide, action?: PetShortcut) => void;
  onPetHover: (cb: (point: { x: number; y: number } | null) => void) => () => void;
  onPetAction: (cb: (id: string) => void) => () => void;
  onSpritesUpdated: (cb: (manifest: SpriteManifest) => void) => () => void;
  onToggleChat: (cb: () => void) => () => void;
  onOpenSettings: (cb: () => void) => () => void;
  onSettingsChanged: (cb: (update: { settings: LunaSettings; thread?: ChatSnapshot }) => void) => () => void;
  openPanel: (kind: PanelKind, opts?: { pendingQuote?: string | null; openJournal?: boolean }) => void;
  togglePanel: (kind: PanelKind) => void;
  closeSelfPanel: () => void;
  movePanelBy: (delta: WindowMoveDelta) => void;
  commitPanelPosition: () => void;
  getPanelBootstrap: (kind: PanelKind) => Promise<PanelBootstrap>;
  reportMotionState: (state: MotionState) => void;
  reportChatPet: (event: ChatPetEvent) => void;
  reportShownRemark: (text: string, scene: RemarkScene) => void;
  onPanelsChanged: (cb: (visibility: PanelVisibility) => void) => () => void;
  onPanelVisibility: (cb: (open: boolean) => void) => () => void;
  onPendingImage: (cb: (dataUrl: string | null) => void) => () => void;
  onPendingQuote?: (cb: (quote: string | null) => void) => () => void;
  onOpenJournal?: (cb: () => void) => () => void;
  openBudgetPanel?: () => void;
  onOpenBudget?: (cb: () => void) => () => void;
  skipGuide?: () => Promise<void>;
  openSchedulePanel?: () => void;
  saveJournalPreferences?: (prefs: import('./journal').JournalPreferences, expectedRevision?: number) => Promise<LunaSettings>;
  getJournalUnread?: () => Promise<boolean>;
  onJournalUnread?: (cb: (unread: boolean) => void) => () => void;
  startAsahiToss?: (payload: AsahiTossStart) => void;
  moveAsahiToss?: (pos: { screenX: number; screenY: number }) => void;
  releaseAsahiToss?: () => void;
  updateAsahiTossTarget?: (pos: { returnX: number; returnY: number }) => void;
  cancelAsahiToss?: () => void;
  onAsahiTossMessage?: (cb: (msg: AsahiTossMessage) => void) => () => void;
  onAsahiTossDone?: (cb: (done: AsahiTossDone) => void) => () => void;
  onAsahiTossCancelled?: (cb: (tossId: number) => void) => () => void;
  finishAsahiToss?: (done: AsahiTossDone) => void;
  onChatStarted: (cb: (evt: ChatStartedEvent) => void) => () => void;
  onMotionStateChanged: (cb: (state: MotionState) => void) => () => void;
}
