// SPDX-License-Identifier: MPL-2.0
import type { EntertainmentSession } from '../shared/entertainment';
import { contextBridge, ipcRenderer } from 'electron';
import type { FocusUpdate } from '../shared/focus-timer';
import type { ScheduleCue } from '../shared/schedule';
import type {
  AsahiTossDone,
  AsahiTossMessage,
  AsahiTossStart,
  ChatSendPayload,
  ChatSnapshot,
  ChatStartedEvent,
  ChatStreamEvent,
  LunaBridgeAPI,
  LunaSettings,
  MediaCue,
  MotionState,
  PanelBootstrap,
  PanelKind,
  PanelVisibility,
  PlatformStatusSnapshot,
  QuietChange,
  SceneCue,
  SpriteManifest,
  WatcherEvent,
  WindowMoveDelta,
} from '../shared/types';

function onChannel<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Send the first movement immediately, then at most one combined delta per
// display frame. Flush synchronously before the release measurement or commit.
function dragChannel(channel: string) {
  let frame: number | undefined;
  let dx = 0, dy = 0;
  let cursor: WindowMoveDelta['cursor'];
  function send() {
    if (dx || dy) ipcRenderer.send(channel, { dx, dy, ...(cursor && { cursor }) });
    dx = dy = 0;
    cursor = undefined;
  }
  function tick() {
    if (!dx && !dy) { frame = undefined; cursor = undefined; return; }
    send();
    frame = requestAnimationFrame(tick);
  }
  return {
    move(delta: WindowMoveDelta) {
      if (!Number.isFinite(delta?.dx) || !Number.isFinite(delta?.dy)) return;
      if (delta.grab && channel === 'luna:move-window-by') {
        if (frame !== undefined) cancelAnimationFrame(frame);
        dx = dy = 0;
        cursor = undefined;
        ipcRenderer.send(channel, { dx: delta.dx, dy: delta.dy, grab: delta.grab,
          ...(delta.cursor && { cursor: delta.cursor }) });
        frame = requestAnimationFrame(tick);
        return;
      }
      if (channel === 'luna:move-window-by') cursor = delta.cursor;
      dx += delta.dx;
      dy += delta.dy;
      if (frame === undefined) {
        send();
        frame = requestAnimationFrame(tick);
      }
    },
    flush() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      send();
    },
  };
}

const petDrag = dragChannel('luna:move-window-by');
const panelDrag = dragChannel('luna:move-panel-by');

const api: LunaBridgeAPI = {
  releaseInfo: () => ipcRenderer.invoke('luna:release-info'),
  copyReleaseInfo: () => ipcRenderer.invoke('luna:copy-release-info'),
  checkRelease: () => ipcRenderer.invoke('luna:check-release'),
  openProjectPage: page => ipcRenderer.invoke('luna:open-project-page', page),
  gameChoices: source => ipcRenderer.invoke('luna:game-choices', source),
  getSettings: () => ipcRenderer.invoke('luna:get-settings'),
  getQuiet: () => ipcRenderer.invoke('luna:get-quiet'),
  onQuietChanged: (cb) => onChannel<QuietChange>('luna:quiet-changed', cb),
  getEntertainment: () => ipcRenderer.invoke('luna:get-entertainment'),
  onEntertainment: cb => onChannel<EntertainmentSession>('luna:entertainment', cb),
  onMediaCue: (cb) => onChannel<MediaCue>('luna:media-cue', cb),
  onSceneCue: (cb) => onChannel<SceneCue>('luna:scene-cue', cb),
  getFocusTimer: () => ipcRenderer.invoke('luna:get-focus-timer'),
  controlFocus: (action, revision) => ipcRenderer.invoke('luna:control-focus', action, revision),
  setTimerPinned: (pos) => ipcRenderer.invoke('luna:set-timer-pinned', pos),
  getTimerTheme: () => ipcRenderer.invoke('luna:get-timer-theme'),
  onTimerTheme: cb => onChannel('luna:timer-theme', cb),
  onScheduleCleared: cb => onChannel('luna:schedule-cleared', cb),
  onFocusChanged: (cb) => onChannel<FocusUpdate>('luna:focus-changed', cb),
  getSchedule: details => ipcRenderer.invoke('luna:get-schedule', details),
  changeSchedule: (command, revision) => ipcRenderer.invoke('luna:change-schedule', command, revision),
  onScheduleChanged: cb => onChannel<number>('luna:schedule-changed', cb),
  onScheduleCue: cb => onChannel<ScheduleCue>('luna:schedule-cue', cb),
  saveSettings: (patch: Partial<LunaSettings>) => ipcRenderer.invoke('luna:save-settings', patch),
  getHistory: () => ipcRenderer.invoke('luna:get-history'),
  getRemarks: () => ipcRenderer.invoke('luna:get-remarks'),
  clearRemarks: scope => ipcRenderer.invoke('luna:clear-remarks', scope),
  getApiUsage: () => ipcRenderer.invoke('luna:get-api-usage'),
  getApiLedger: () => ipcRenderer.invoke('luna:get-api-ledger'),
  shareTaskHint: (text, id) => ipcRenderer.invoke('luna:share-task-hint', text, id),
  recordRemark: entry => ipcRenderer.send('luna:record-remark', entry),
  generateRemark: (scene, ticket) => ipcRenderer.invoke('luna:generate-remark', scene, ticket),
  getWorkReport: preview => ipcRenderer.invoke('luna:work-report', preview),
  workSkipped: (ticket, reason) => ipcRenderer.send('luna:work-skipped', ticket, reason),
  onRemarksChanged: cb => onChannel<void>('luna:remarks-changed', cb),
  getLegacyHistory: () => ipcRenderer.invoke('luna:get-legacy-history'),
  clearHistory: (threadId, forgetMemory) => ipcRenderer.invoke('luna:clear-history', threadId, forgetMemory),
  memories: (action) => ipcRenderer.invoke('luna:memories', action),
  journal: (action) => ipcRenderer.invoke('luna:journal', action),
  archive: (action) => ipcRenderer.invoke('luna:archive', action),
  onJournalChanged: (cb) => onChannel('luna:journal-changed', cb),
  onLifeCue: (cb) => onChannel('luna:life-cue', cb),
  sendChat: (payload: ChatSendPayload) => ipcRenderer.invoke('luna:send-chat', payload),
  abortChat: (requestId: string) => ipcRenderer.invoke('luna:abort-chat', requestId),
  checkProviderHealth: (draft) => ipcRenderer.invoke('luna:check-provider-health', draft),
  listModels: (draft) => ipcRenderer.invoke('luna:list-models', draft),
  getAgyUsage: () => ipcRenderer.invoke('luna:get-agy-usage'),
  getPlatformStatus: () => ipcRenderer.invoke('luna:get-platform-status'),
  getSpriteManifest: () => ipcRenderer.invoke('luna:get-sprite-manifest'),
  openBridgePluginFolder: () => ipcRenderer.invoke('luna:open-bridge-plugin-folder'),
  captureScreen: () => ipcRenderer.invoke('luna:capture-screen'),
  requestPetCapture: () => ipcRenderer.invoke('luna:request-pet-capture'),
  onPetCapture: cb => onChannel<void>('luna:pet-capture', cb),
  readClipboardImage: () => ipcRenderer.invoke('luna:read-clipboard-image'),
  setIgnoreMouseEvents: (ignore: boolean) => ipcRenderer.send('luna:set-ignore-mouse', ignore),
  moveWindowBy: petDrag.move,
  getWindowBounds: () => { petDrag.flush(); return ipcRenderer.invoke('luna:get-window-bounds'); },
  finishWindowDrag: () => { petDrag.flush(); return ipcRenderer.invoke('luna:get-window-bounds', true); },
  onStageBounds: cb => onChannel('luna:stage-bounds', cb),
  setWindowPosition: (x: number, y: number) => ipcRenderer.send('luna:set-window-position', { x, y }),
  hideWindow: () => ipcRenderer.send('luna:hide-window'),
  quitApp: () => ipcRenderer.send('luna:quit-app'),
  onChatStream: (cb) => onChannel<ChatStreamEvent>('luna:chat-stream', cb),
  onWatcherEvent: (cb) => onChannel<WatcherEvent>('luna:watcher-event', cb),
  onPlatformStatus: (cb) => onChannel<PlatformStatusSnapshot>('luna:platform-status', cb),
  setPanelSide: side => ipcRenderer.send('luna:panel-side', side),
  openPetMenu: (busy, side, action) => ipcRenderer.send('luna:pet-menu', busy, side, ...(action ? [action] : [])),
  onPetHover: cb => onChannel<{ x: number; y: number } | null>('luna:pet-hover', cb),
  onPetAction: (cb) => onChannel<string>('luna:pet-action', cb),
  onSpritesUpdated: (cb) => onChannel<SpriteManifest>('luna:sprites-updated', cb),
  onToggleChat: (cb) => onChannel<void>('luna:toggle-chat', () => cb()),
  onOpenSettings: (cb) => onChannel<void>('luna:open-settings', () => cb()),
  onSettingsChanged: (cb) =>
    onChannel<{ settings: LunaSettings; thread?: ChatSnapshot }>('luna:settings-changed', cb),
  openPanel: (kind: PanelKind, opts?: { pendingQuote?: string | null; openJournal?: boolean }) =>
    ipcRenderer.send('luna:open-panel', kind, opts),
  togglePanel: (kind: PanelKind) => ipcRenderer.send('luna:toggle-panel', kind),
  closeSelfPanel: () => ipcRenderer.send('luna:close-self-panel'),
  movePanelBy: panelDrag.move,
  commitPanelPosition: () => { panelDrag.flush(); ipcRenderer.send('luna:commit-panel-position'); },
  getPanelBootstrap: (kind: PanelKind) => ipcRenderer.invoke('luna:get-panel-bootstrap', kind) as Promise<PanelBootstrap>,
  reportMotionState: (state: MotionState) => ipcRenderer.send('luna:report-motion-state', state),
  reportChatPet: (event) => ipcRenderer.send('luna:chat-pet', event),
  reportShownRemark: (text, scene) => ipcRenderer.send('luna:remark-shown', text, scene),
  onPanelsChanged: (cb) => onChannel<PanelVisibility>('luna:panels-changed', cb),
  onPanelVisibility: (cb) => onChannel<boolean>('luna:panel-visibility', cb),
  onPendingImage: (cb) => onChannel<string | null>('luna:panel-pending-image', cb),
  onPendingQuote: (cb) => onChannel<string | null>('luna:panel-pending-quote', cb),
  onOpenJournal: (cb) => onChannel<void>('luna:panel-open-journal', () => cb()),
  openBudgetPanel: () => ipcRenderer.send('luna:open-budget-panel'),
  onOpenBudget: cb => onChannel<void>('luna:panel-open-budget', cb),
  skipGuide: () => ipcRenderer.invoke('luna:skip-guide'),
  openSchedulePanel: () => ipcRenderer.send('luna:open-schedule-panel'),
  saveJournalPreferences: (prefs, expectedRevision) => ipcRenderer.invoke('luna:save-journal-preferences', prefs, expectedRevision),
  getJournalUnread: () => ipcRenderer.invoke('luna:get-journal-unread'),
  onJournalUnread: (cb) => onChannel<boolean>('luna:journal-unread', cb),
  startAsahiToss: (payload: AsahiTossStart) => ipcRenderer.send('luna:asahi-toss-start', payload),
  moveAsahiToss: (pos: { screenX: number; screenY: number }) => ipcRenderer.send('luna:asahi-toss-move', pos),
  releaseAsahiToss: () => ipcRenderer.send('luna:asahi-toss-release'),
  updateAsahiTossTarget: (pos: { returnX: number; returnY: number }) => ipcRenderer.send('luna:asahi-toss-target', pos),
  cancelAsahiToss: () => ipcRenderer.send('luna:asahi-toss-cancel'),
  onAsahiTossMessage: cb => {
    const off = onChannel<AsahiTossMessage>('luna:asahi-toss-message', cb);
    ipcRenderer.send('luna:asahi-toss-ready');
    return off;
  },
  onAsahiTossCancelled: cb => onChannel<number>('luna:asahi-toss-cancelled', cb),
  onAsahiTossDone: (cb) => onChannel<AsahiTossDone>('luna:asahi-toss-done', cb),
  finishAsahiToss: (done: AsahiTossDone) => ipcRenderer.send('luna:asahi-toss-finish', done),
  onChatStarted: (cb) => onChannel<ChatStartedEvent>('luna:chat-started', cb),
  onMotionStateChanged: (cb) => onChannel<MotionState>('luna:motion-state-changed', cb),
};

contextBridge.exposeInMainWorld('luna', api);
