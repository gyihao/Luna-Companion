// SPDX-License-Identifier: MPL-2.0
import { checkRelease, projectPage } from './releases';
import { exampleBuild } from '../shared/public-repository.mjs';
import { BudgetStop } from './api-meter';
import { defaultManor } from '../shared/manor';
import { version as productVersion } from '../../package.json';
import { release as systemRelease } from 'node:os';
import { SceneMemory, scheduleRef } from './memory/scenes';
import { Journal } from './memory/journal';
import { Autonomy } from './autonomy';
import { ArchiveVault } from './archive';
import { furnitureAction, furnitureNames } from '../shared/furniture';
import type { FurnitureMode } from '../shared/furniture';
import type { ArchiveAction } from '../shared/archive';
import type { JournalAction } from '../shared/journal';
import { MemoryCompanion, privateTurn } from './memory/companion';
import type { MemoryAction } from '../shared/memory-actions';
import { SharedMemory } from './memory';
import { writingPaused } from '../shared/pauses';
import { destinationChanged } from '../shared/endpoint';
import { memoryAccess } from '../shared/memory-policy';
import { remarkContext } from './remark-context';
import { entertainmentMenu } from './entertainment-menu';
import type { EntertainmentSignal, ManualScene } from '../shared/entertainment';
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  safeStorage,
  globalShortcut,
  ipcMain,
  Menu,
  powerMonitor,
  protocol,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import { spriteDirectory, spriteManifest, spriteResponse } from './sprite-assets';
import {
  type ActiveChatSnapshot,
  type ChatSendPayload,
  type ChatStartedEvent,
  type LunaSettings,
  type MotionState,
  type PanelBootstrap,
  type PanelKind,
  type PanelSide,
  type PlatformStatusSnapshot,
  type PlatformPulse,
  type SpriteManifest,
  type WatcherEvent,
  type WindowMoveDelta,
} from '../shared/types';
import { capturePrimaryScreen, readClipboardImage } from './capture';
import { createDesktopSensing } from './desktop-sensing';
import { createPanelManager, WindowDrag, type PanelManager } from './panels';
import { clearPanelHistory, panelBootstrap, petThread, publishPanelSettings } from './panel-data';
import { ProviderManager } from './providers';
import { registerRemarks } from './remarks';
import { LiveChatContext } from './chat-context';
import { LunaStore } from './store';
import { WorkSignals } from '../shared/work-signals';
import { createLunaTrayIcon, loadLunaAppIcon } from './trayIcon';
import {
  clearBridgeRuntimePointer, preparePortableStartup, finishPortableMigration, isPortableMode,
  maybeMigrateLegacyUserData, syncBridgeRuntimePointer,
} from './portable';
import { AntigravityWatcher } from './watchers/antigravity';
import { WatcherBus } from './watchers/bus';
import { ClockCareWatcher } from './watchers/clockCare';
import { CodexWatcher } from './watchers/codex';
import { activeScale, stagePlacement } from '../shared/stage';
import { actorArea, homeStage, refitDesktop, restoreDesktop, storedSize } from '../shared/desktop-stage';
import { PetPointer } from './pet-pointer';
import { TrayYieldController } from './tray-yield';
import { TimerWindowController } from './timer-window';
import { fallbackMenu, petMenu, petShortcut } from './petMenu';
import { FocusTimer } from './focus-timer';
import { isFocusing } from '../shared/focus-timer';
import { runningTimer } from '../shared/mini-timer';
import { canOfferReminder, focusForPet, focusMenu, registerFocusControls } from './focus-controls';
import { registerSchedule, ScheduleWatcher } from './schedule';
import { registerGameChoices } from './game-choices';
import { AsahiTossController } from './asahi-toss';
import { developmentServer, fromAppWindow, loadAppWindow, restrictBrowserPermissions } from './window-security';

const devServerUrl = developmentServer(app.isPackaged || exampleBuild, process.env.VITE_DEV_SERVER_URL);
const rendererFile = path.join(__dirname, '../renderer/index.html');

// Register privileged asset protocol before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'luna-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const STAGE_WIDTH = 860;
const STAGE_HEIGHT = 680;

let mainWindow: BrowserWindow | null = null;
let panels: PanelManager | null = null;
let tray: Tray | null = null;
let store: LunaStore;
let providerManager: ProviderManager;
let memory: SharedMemory;
let companion: MemoryCompanion;
let scenes: SceneMemory;
let journal: Journal;
let autonomy: Autonomy;
let archive: ArchiveVault;
let remarks: ReturnType<typeof registerRemarks>;
let watcherBus: WatcherBus;
let focusTimer: FocusTimer;
let schedule: ScheduleWatcher;
let desktop: ReturnType<typeof createDesktopSensing>;
// Manual choices are session-only. Only the actor receives the current title.
let petPointer: PetPointer | undefined;
let gameActive = false;
let manualScene: ManualScene | undefined;
function publishEntertainment(signal: EntertainmentSignal = desktop.entertainment) {
  if (signal.music || signal.video || signal.game || manualScene) autonomy?.interrupt();
  if (signal.game && !gameActive) petPointer?.raise();
  gameActive = !!signal.game;
  sendToMain('luna:entertainment', { signal, manual: manualScene });
}
let codexWatcher: CodexWatcher;
let antigravityWatcher: AntigravityWatcher;
let spriteWatcher: fs.FSWatcher | null = null;
let currentHotkey = '';
let revision = 0;
let petSide: PanelSide = 'left';
let recentEvents: WatcherEvent[] = [];
let lastMotionState: MotionState = 'loading';
let attachmentEpoch = 0;
let chatVisible = false;
let pendingImage: string | null = null;
let pendingQuote: string | null = null;
let pendingOpenJournal = false;
let pendingOpenBudget = false;
let asahiToss: AsahiTossController | null = null;
let activeChat: ActiveChatSnapshot | null = null;
const chatContext = new LiveChatContext();

function contextAvailable() {
  const quiet = desktop.windows.snapshot;
  return !quiet.locked && !quiet.suspended && !quiet.away && !quiet.foreground && !quiet.manual;
}

function isPetFrame(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return fromAppWindow(event, mainWindow);
}

function isTimerFrame(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return fromAppWindow(event, timerWindow?.getWindow());
}

function isPanelKind(value: unknown): value is PanelKind {
  return value === 'chat' || value === 'status' || value === 'settings';
}

function sessionActive() {
  const snapshot = desktop?.windows.snapshot;
  return !!snapshot && !snapshot.locked && !snapshot.suspended;
}

function activePanel(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent, kind: PanelKind) {
  return sessionActive() && panels?.kindForEvent(event) === kind && panels.getVisibility()[kind] &&
    panels.getWindow(kind)?.isVisible() === true;
}

function isAppFrame(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return Boolean(isPetFrame(event) || panels?.kindForEvent(event));
}

function isChatFrame(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return Boolean(isPetFrame(event) || panels?.kindForEvent(event) === 'chat');
}

function assertAppFrame(event: Electron.IpcMainInvokeEvent): void {
  if (!isAppFrame(event)) throw new Error('拒绝未授权的窗口请求');
}

function assertSettingsFrame(event: Electron.IpcMainInvokeEvent): void {
  if (panels?.kindForEvent(event) !== 'settings' || !settingsUnlocked())
    throw new Error('请在偏好设置中操作。');
}

function assertChatFrame(event: Electron.IpcMainInvokeEvent): void {
  if (!isChatFrame(event)) throw new Error('拒绝未授权的对话窗口请求');
}

function sendToMain(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function openDetachedPanel(kind: PanelKind, opts?: { pendingImage?: string | null; pendingQuote?: string | null; openJournal?: boolean }): void {
  if (kind === 'chat' && opts && 'pendingImage' in opts) {
    pendingImage = opts.pendingImage ?? null;
  }
  if (kind === 'chat' && opts && 'pendingQuote' in opts) {
    pendingQuote = opts.pendingQuote ?? null;
  }
  if (kind === 'settings' && opts?.openJournal) {
    pendingOpenJournal = true;
    pendingOpenBudget = false;
  }
  panels?.open(kind);
  if (kind === 'chat' && opts && 'pendingImage' in opts) {
    panels?.broadcast('luna:panel-pending-image', pendingImage, ['chat']);
  }
  if (kind === 'chat' && opts && 'pendingQuote' in opts) {
    panels?.broadcast('luna:panel-pending-quote', pendingQuote, ['chat']);
  }
  if (kind === 'settings' && opts?.openJournal) {
    panels?.broadcast('luna:panel-open-journal', undefined, ['settings']);
  }
}

function resolveBridgePluginDir(): string {
  return path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'bridge-plugin/luna-bridge');
}

const workSignals = new WorkSignals();
let usageRequest = 0;
function getPlatformSnapshot(): PlatformStatusSnapshot {
  return {
    revision,
    pulseSeq: workSignals.watermark,
    codex: codexWatcher.getStatus(),
    antigravity: antigravityWatcher.getStatus(),
  };
}

function broadcastPlatformStatus(pulses: PlatformPulse[] = []): void {
  revision++;
  const snapshot = getPlatformSnapshot();
  if ([snapshot.codex, snapshot.antigravity].some(item => ['running', 'waiting'].includes(item.state)))
    autonomy?.interrupt();
  if (pulses.length) snapshot.pulses = pulses;
  scenes.work('codex', snapshot.codex, () => codexWatcher.taskHint());
  scenes.work('antigravity', snapshot.antigravity, () => antigravityWatcher.taskHint());
  remarks?.observe(snapshot);
  sendToMain('luna:platform-status', snapshot);
  panels?.broadcast('luna:platform-status', snapshot, ['status', 'settings']);
}

function buildSpriteManifest(): SpriteManifest {
  return spriteManifest(app.getAppPath());
}

function registerAssetProtocol(): void {
  const root = app.getAppPath();
  protocol.handle('luna-asset', request => spriteResponse(root, request));
}

function watchSpritesDirectory(): void {
  const defaultDir = spriteDirectory(app.getAppPath());
  if (!defaultDir) return;
  let debounce: NodeJS.Timeout | null = null;
  try {
    spriteWatcher = fs.watch(defaultDir, () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => {
        const next = buildSpriteManifest();
        sendToMain('luna:sprites-updated', next);
      }, 280);
    });
    spriteWatcher.on('error', () => spriteWatcher?.close());
  } catch {
    // Non-fatal if OS watcher unavailable
  }
}

function createMainWindow(): BrowserWindow {
  const settings = store.getSettings();
  const savedPos = settings.appearance.windowPosition;
  const savedSize = savedPos && storedSize(savedPos);
  const targetDisplay = savedPos
    ? screen.getDisplayMatching(savedSize
      ? actorArea({ ...savedPos, ...savedSize }, settings.appearance)
      : { x: savedPos.x, y: savedPos.y, width: STAGE_WIDTH, height: STAGE_HEIGHT })
    : screen.getPrimaryDisplay();
  const { x, y, width, height } = restoreDesktop(settings.appearance, targetDisplay.workArea, targetDisplay.bounds);
  petSide = stagePlacement({ x, y, width, height, workArea: targetDisplay.workArea }).side;
  const win = new BrowserWindow({
    show: false,
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    // Only the transparent actor stays non-activating. The separate chat
    // and settings windows still take focus for normal keyboard input.
    focusable: process.platform !== 'win32',
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: settings.appearance.alwaysOnTop,
    backgroundColor: '#00000000',
    title: '露娜桌宠 · Luna Companion',
    icon: loadLunaAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (settings.appearance.alwaysOnTop) {
    win.setAlwaysOnTop(true, 'screen-saver');
  }
  petPointer = new PetPointer(win, () => screen.getCursorScreenPoint(),
    point => win.webContents.send('luna:pet-hover', point), () => {
      const state = desktop.windows.snapshot;
      return process.platform === 'win32' && !state.locked && !state.suspended && !state.away;
    }, () => process.platform === 'win32' && store.getSettings().appearance.alwaysOnTop &&
      gameActive &&
      !trayYield.isYielding('main') &&
      !Object.values(panels?.getVisibility() ?? {}).some(Boolean));
  trayYield.register({
    id: 'main',
    isAlive: () => !win.isDestroyed(),
    isVisible: () => !win.isDestroyed() && win.isVisible(),
    getBounds: () => win.getBounds(),
    wantsAlwaysOnTop: () => store.getSettings().appearance.alwaysOnTop,
    topmostLevel: () => 'screen-saver',
    setAlwaysOnTop: (flag, level) => { if (!win.isDestroyed()) win.setAlwaysOnTop(flag, level); },
    setOpacity: (opacity) => { if (!win.isDestroyed()) win.setOpacity(opacity); },
    setClickThroughYield: (yielding) => petPointer?.setYielding(yielding),
  });
  win.on('show', () => {
    petPointer?.sync();
    desktop.windows.syncCompanionship();
    if (store.getSettings().appearance.alwaysOnTop && !trayYield.isYielding('main')) win.setAlwaysOnTop(true, 'screen-saver');
  });

  // Start click-through by default; renderer toggles false when hovering opaque Luna pixels or UI panels
  win.setIgnoreMouseEvents(true, { forward: true });

  loadAppWindow(win, rendererFile, devServerUrl, { detachedPanels: '1' });

  win.on('hide', () => {
    asahiToss?.cancel();
    petPointer?.stop();
    desktop.windows.syncCompanionship();
  });
  win.on('closed', () => {
    trayYield.unregister('main');
    petPointer?.stop();
    petPointer = undefined;
    mainWindow = null;
    desktop.windows.syncCompanionship();
  });

  return win;
}

function setPetVisible(visible: boolean): void {
  if (!visible) {
    autonomy?.interrupt();
    asahiToss?.cancel();
  }
  if (visible && !mainWindow) mainWindow = createMainWindow();
  desktop.windows.setPetVisible(visible);
  refreshTrayMenu();
}

function restorePet(): void {
  if (!desktop || desktop.windows.snapshot.locked || desktop.windows.snapshot.suspended) return;
  setPetVisible(true);
}

function focusItems() {
  return focusMenu(focusTimer, () => openDetachedPanel('status'));
}

let quittingGracefully = false;
function requestGracefulQuit(): void {
  if (quittingGracefully) return;
  quittingGracefully = true;
  const win = mainWindow;
  if (!win || win.isDestroyed() || !win.isVisible()) {
    app.quit();
    return;
  }
  let step = 0;
  const total = 12;
  const timer = setInterval(() => {
    step += 1;
    if (win.isDestroyed()) {
      clearInterval(timer);
      app.quit();
      return;
    }
    const opacity = Math.max(0, 1 - step / total);
    try { win.setOpacity(opacity); } catch { /* ignore */ }
    if (step >= total) {
      clearInterval(timer);
      app.quit();
    }
  }, 20);
}

function syncAutoStart(enabled: boolean): void {
  if (exampleBuild || process.platform !== 'win32') return;
  if (!app.isPackaged && !isPortableMode()) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
      args: ['--autostart'],
      name: 'LunaCompanion',
    });
  } catch {
    // ignore permission errors on restricted systems
  }
}
const trayYield = new TrayYieldController();
let timerWindow: TimerWindowController | null = null;
let trayMenu: Menu | null = null;
const petDrag = new WindowDrag();

function syncFloatingTimer(): void {
  if (!timerWindow) return;
  const s = store.getSettings();
  const focusRunning = !!runningTimer(focusTimer.snapshot);
  const visible = s.appearance.miniTimerWidget !== false && focusRunning;
  timerWindow.sync(s.appearance.miniTimerPinned, visible, s.appearance.alwaysOnTop, s.manor?.theme);
}

function rescueDesktopWindows(): void {
  if (!desktop || desktop.windows.snapshot.locked || desktop.windows.snapshot.suspended) return;
  petDrag.reset();
  asahiToss?.cancel?.();
  trayYield.restoreAll();
  setPetVisible(true);
  if (mainWindow && !mainWindow.isDestroyed()) {
    fitStage(mainWindow, true);
    desktop.windows.refresh();
    if (mainWindow.isVisible() && store.getSettings().appearance.alwaysOnTop && !trayYield.isYielding('main')) {
      mainWindow.moveTop();
    }
  }
  panels?.fitToDisplays();
  timerWindow?.rescue(true);
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const settings = store.getSettings();
  const wanted = !!mainWindow && desktop.windows.wantsPet;
  const withdrawn = desktop.windows.snapshot.foreground === 'hide';

  const menu = Menu.buildFromTemplate([
    {
      label: desktop.windows.hiddenForHour ? '提前唤回露娜（取消定时隐藏）' : withdrawn ? (wanted ? '退场结束后保持隐藏' : '退场结束后显示露娜')
        : (wanted ? '隐藏露娜' : '唤出露娜'),
      click: () => setPetVisible(!wanted),
    },
    {
      label: '找回桌面窗口',
      click: () => rescueDesktopWindows(),
    },
    {
      label: currentHotkey ? `打开对话面板 (${currentHotkey})` : '打开对话面板',
      click: () => {
        panels?.toggle('chat');
      },
    },
    ...focusItems(),
    { type: 'separator' },
    {
      label: '前台应用与全屏识别暂不可用，将自动重试',
      visible: desktop.unavailable.foreground,
      enabled: false,
    },
    {
      label: '媒体播放识别暂不可用，将自动重试',
      visible: desktop.unavailable.media,
      enabled: false,
    },
    {
      label: '安静陪伴',
      type: 'checkbox',
      checked: settings.watchers.quietMode === true,
      click: (item) => {
        saveSettingsRuntime({
          watchers: { ...store.getSettings().watchers, quietMode: item.checked },
        });
      },
    },
    {
      label: '始终置顶显示',
      type: 'checkbox',
      checked: settings.appearance.alwaysOnTop,
      click: (item) => {
        saveSettingsRuntime({
          appearance: { ...store.getSettings().appearance, alwaysOnTop: item.checked },
        });
      },
    },
    {
      label: '偏好设置',
      click: () => {
        openDetachedPanel('settings');
      },
    },
    { type: 'separator' },
    {
      label: '退出露娜桌宠',
      click: () => requestGracefulQuit(),
    },
  ]);

  menu.on('menu-will-show', () => trayYield.setOwnMenuOpen(true));
  menu.on('menu-will-close', () => trayYield.setOwnMenuOpen(false));
  trayMenu = menu;
}

function setupTray(): void {
  tray = new Tray(createLunaTrayIcon());
  tray.setToolTip('露娜桌宠 · Luna Companion');
  tray.on('click', () => {
    if (!mainWindow || !desktop.windows.wantsPet) setPetVisible(true);
    else panels?.toggle('chat');
  });
  tray.on('right-click', () => {
    refreshTrayMenu();
    if (trayMenu) {
      tray?.popUpContextMenu(trayMenu);
    }
  });
  refreshTrayMenu();
}

// Keep the previous shortcut until the settings transaction has actually committed.
function reserveHotkey(hotkey: string): ((saved: boolean) => void) | undefined {
  const trimmed = hotkey.trim();
  const previous = currentHotkey;
  if (trimmed.toLowerCase() === previous.toLowerCase()) return () => {};
  try {
    if (trimmed && !globalShortcut.register(trimmed, () => {
      if (currentHotkey === trimmed && sessionActive()) panels?.toggle('chat');
    })) return;
  } catch { return; }
  return saved => {
    if (!saved) {
      if (trimmed) globalShortcut.unregister(trimmed);
      return;
    }
    currentHotkey = trimmed;
    if (previous) globalShortcut.unregister(previous);
  };
}

function desktopBounds(win: BrowserWindow) {
  const b = win.getBounds();
  const workArea = screen.getDisplayMatching(actorArea(b, store.getSettings().appearance)).workArea;
  return { x: b.x, y: b.y, width: b.width, height: b.height, workArea };
}

function rememberStage(win: BrowserWindow) {
  const bounds = desktopBounds(win);
  const { x, y, width, height } = bounds;
  petSide = stagePlacement(bounds).side;
  store.saveWindowPosition(x, y, { side: petSide, width, height });
  return bounds;
}

function fitStage(win: BrowserWindow, rescue = false) {
  const bounds = win.getBounds();
  const appearance = store.getSettings().appearance;
  const display = rescue ? screen.getPrimaryDisplay() : screen.getDisplayMatching(actorArea(bounds, appearance));
  const next = rescue ? homeStage(appearance, display.workArea) :
    refitDesktop(bounds, appearance, display.workArea, display.bounds);
  if (next.x !== bounds.x || next.y !== bounds.y || next.width !== bounds.width || next.height !== bounds.height) {
    win.setBounds(next, false);
  }
  sendToMain('luna:stage-bounds', rememberStage(win));
}

function invalidateAttachments() {
  attachmentEpoch++;
  pendingImage = null;
  pendingQuote = null;
}

function chatVisibilityChanged(visible: boolean) {
  if (visible === chatVisible) return;
  chatVisible = visible;
  if (visible) attachmentEpoch++;
  else invalidateAttachments();
}

function resetChat() {
  autonomy?.interrupt(true);
  journal?.cancel();
  chatContext.clear();
  providerManager.abort();
  invalidateAttachments();
  activeChat = null;
}

function saveSettingsRuntime(patch: Partial<LunaSettings>, fromRenderer = false): LunaSettings {
  const previous = store.getSettings();
  const previousId = store.threadId;
  const version = store.generationVersion;
  const resolvedPatch = fromRenderer ? store.resolveDraftSettings(patch) : patch;
  const hotkey = resolvedPatch.appearance?.globalHotkey;
  const finish = typeof hotkey === 'string' && hotkey !== previous.appearance.globalHotkey
    ? reserveHotkey(hotkey) : () => {};
  if (!finish) throw Error('快捷键不可用，请换一个组合。');
  let settings: LunaSettings;
  try {
    settings = store.saveSettings(resolvedPatch);
  } catch (err) {
    finish(false);
    throw err;
  }
  finish(true);
  if (previous.agyCli.binaryPath !== settings.agyCli.binaryPath) {
    usageRequest++;
    workSignals.resetQuota();
  }

  const chatChanged = previousId !== store.threadId || destinationChanged(previous, settings);
  if (chatChanged) resetChat();
  if (chatChanged || version !== store.generationVersion) {
    providerManager.invalidate();
    chatContext.clear();
    companion.invalidate();
    scenes.reset();
    journal?.configure();
  }
  if (chatChanged || version !== store.generationVersion ||
      previous.appearance.motionLines !== settings.appearance.motionLines ||
      JSON.stringify(previous.companionship) !== JSON.stringify(settings.companionship)) autonomy?.configure();
  const publicSettings = store.getPublicSettings();
  archive?.settingsChanged(previous, settings);
  remarks?.reconfigure();
  if (manualScene && previous.entertainment[manualScene].enabled && !settings.entertainment[manualScene].enabled) {
    manualScene = undefined;
    publishEntertainment();
  }
  desktop.reconfigure();
  schedule.reconfigure();
  focusTimer.reconfigure();
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (previous.appearance.framing !== settings.appearance.framing ||
        activeScale(previous.appearance) !== activeScale(settings.appearance)) {
      fitStage(mainWindow);
    }
    if (previous.appearance.alwaysOnTop !== settings.appearance.alwaysOnTop) {
      mainWindow.setAlwaysOnTop(
        settings.appearance.alwaysOnTop,
        settings.appearance.alwaysOnTop ? 'screen-saver' : 'normal',
      );
      panels?.syncAlwaysOnTop(settings.appearance.alwaysOnTop);
    }
  }
  const chatReadable = sessionActive() && panels?.getVisibility().chat && panels.getWindow('chat')?.isVisible();
  const thread = chatChanged ? (chatReadable ? store.getHistory() : petThread(store.threadId)) : undefined;
  publishPanelSettings(sendToMain, panels, publicSettings, thread, !!chatReadable);
  desktop.windows.refresh();
  if (previous.watchers.codexEnabled !== settings.watchers.codexEnabled ||
      previous.remarks.readCodex !== settings.remarks.readCodex ||
      previous.remarks.readCodexGoals !== settings.remarks.readCodexGoals ||
      previous.remarks.shareCodexContext !== settings.remarks.shareCodexContext ||
      previous.remarks.readCodexSteps !== settings.remarks.readCodexSteps)
    codexWatcher?.reconfigure();
  if (previous.watchers.antigravityEnabled !== settings.watchers.antigravityEnabled ||
      previous.remarks.readAntigravity !== settings.remarks.readAntigravity ||
      previous.watchers.bridgePort !== settings.watchers.bridgePort) {
    antigravityWatcher?.reconfigure();
  }
  if (previous.appearance.autoStart !== settings.appearance.autoStart) {
    syncAutoStart(settings.appearance.autoStart === true);
  }
  syncFloatingTimer();
  refreshTrayMenu();
  return publicSettings;
}

function assertPetFrame(event: Electron.IpcMainInvokeEvent): void {
  if (!isPetFrame(event)) throw new Error('拒绝未授权的窗口请求');
}

function journalChanged() {
  panels?.broadcast('luna:journal-changed', undefined, ['settings']);
  const unread = journal?.getUnread() ?? false;
  sendToMain('luna:journal-unread', unread);
  panels?.broadcast('luna:journal-unread', unread, ['settings']);
}

function settingsUnlocked() {
  return sessionActive() && !!panels?.getVisibility().settings && panels.getWindow('settings')?.isVisible() === true;
}

function registerIpcHandlers(): void {
  let checking = false;
  const diagnostics = () => [
    '露娜桌宠 v' + productVersion, 'Windows ' + systemRelease() + ' ' + process.arch,
    'Electron ' + process.versions.electron, 'Chromium ' + process.versions.chrome,
    'GPU 合成 ' + (app.getGPUFeatureStatus().gpu_compositing ?? '未知'),
  ].join(' · ');
  ipcMain.handle('luna:release-info', event => {
    assertSettingsFrame(event);
    return { version:productVersion, configured:!!projectPage('home'), diagnostics:diagnostics() };
  });
  ipcMain.handle('luna:copy-release-info', event => {
    assertSettingsFrame(event);
    return clipboard.writeText(diagnostics());
  });
  ipcMain.handle('luna:open-project-page', (event, page) => {
    assertSettingsFrame(event);
    const target = projectPage(page);
    if (!target) throw Error('公开地址尚未配置');
    return shell.openExternal(target);
  });
  ipcMain.handle('luna:check-release', async event => {
    assertSettingsFrame(event);
    if (checking) return { state:'busy' };
    checking = true;
    try {
      const result = await checkRelease(productVersion);
      assertSettingsFrame(event);
      return result;
    } finally { checking = false; }
  });
  registerGameChoices(ipcMain, () => store.getSettings().watchers, event => activePanel(event, 'settings'));
  registerSchedule(ipcMain, schedule, event => activePanel(event, 'status'));
  registerFocusControls(ipcMain, focusTimer, event => (sessionActive() && isPetFrame(event)) ||
    activePanel(event, 'status'), event => isPetFrame(event) || isTimerFrame(event) || panels?.kindForEvent(event) === 'status');
  ipcMain.handle('luna:get-api-usage', event => {
    assertAppFrame(event);
    try { return providerManager.meter.snapshot(); }
    catch (error) {
      throw Error(error instanceof BudgetStop ? '账本受保护，已暂停在线调用。' : '暂时无法读取用量账本。');
    }
  });
  ipcMain.handle('luna:get-api-ledger', event => {
    assertSettingsFrame(event);
    return providerManager.meter.ledgerSummary();
  });
  ipcMain.handle('luna:share-task-hint', (event, text, id) => {
    const allowedPanel = activePanel(event, 'settings') || activePanel(event, 'status');
    if (!allowedPanel || typeof text !== 'string' || text.length > 256 || typeof id !== 'string' || !id) return false;
    const prefs = store.getSettings();
    if (!prefs.watchers.antigravityEnabled || !prefs.remarks.readAntigravity) return false;
    return antigravityWatcher.shareHint(text, id, () => remarks.cancel());
  });
  ipcMain.handle('luna:skip-guide', event => {
    assertSettingsFrame(event);
    const guide = store.getSettings().guide;
    if (!guide?.welcome) return;
    try { saveSettingsRuntime({ guide: { ...guide, welcome: false } }); }
    catch { throw Error('未能保存引导设置，请检查程序目录是否可写。'); }
  });
  ipcMain.handle('luna:save-journal-preferences', (event, prefs, expectedRevision?: number) => {
    assertSettingsFrame(event);
    if (!prefs || typeof prefs !== 'object') throw new Error('无效的手账设置');
    if (expectedRevision !== undefined && expectedRevision !== (store.getSettings().engines?.revision ?? 0))
      throw Error('模型或授权已更改，请重新打开偏好设置。');
    return saveSettingsRuntime({ journal: prefs }, true);
  });
  ipcMain.handle('luna:get-journal-unread', (event) => {
    assertAppFrame(event);
    return journal?.getUnread() ?? false;
  });
  ipcMain.on('luna:open-schedule-panel', (event) => {
    if (!sessionActive() || !isAppFrame(event)) return;
    if (store.getSettings().watchers.scheduleEnabled) {
      schedule.requestOpen();
      openDetachedPanel('status');
    }
  });
  function openBudget() {
    pendingOpenJournal = false;
    pendingOpenBudget = true;
    openDetachedPanel('settings');
    panels?.broadcast('luna:panel-open-budget', undefined, ['settings']);
  }
  ipcMain.on('luna:open-budget-panel', event => {
    if (sessionActive() && isPetFrame(event)) openBudget();
  });
  ipcMain.on('luna:asahi-toss-ready', event => asahiToss?.handleReady(event));
  ipcMain.on('luna:asahi-toss-start', (event, payload) => {
    if (!isPetFrame(event) || !payload || typeof payload !== 'object') return;
    if (!contextAvailable() || !mainWindow?.isVisible()) {
      if (Number.isSafeInteger(payload.tossId)) sendToMain('luna:asahi-toss-cancelled', payload.tossId);
      return;
    }
    asahiToss?.start(payload);
  });
  ipcMain.on('luna:asahi-toss-move', (event, pos) => {
    if (!isPetFrame(event) || !pos || typeof pos.screenX !== 'number' || typeof pos.screenY !== 'number') return;
    asahiToss?.move(pos.screenX, pos.screenY);
  });
  ipcMain.on('luna:asahi-toss-release', (event) => {
    if (!isPetFrame(event)) return;
    asahiToss?.release();
  });
  ipcMain.on('luna:asahi-toss-target', (event, pos) => {
    if (!isPetFrame(event) || !pos || typeof pos.returnX !== 'number' || typeof pos.returnY !== 'number') return;
    asahiToss?.updateTarget(pos.returnX, pos.returnY);
  });
  ipcMain.on('luna:asahi-toss-cancel', (event) => {
    if (!isPetFrame(event)) return;
    asahiToss?.cancel();
  });
  ipcMain.on('luna:asahi-toss-finish', (event, done) => {
    asahiToss?.handleDone(event, done);
  });
  ipcMain.handle('luna:get-entertainment', event => {
    assertPetFrame(event);
    return { signal: desktop.entertainment, manual: manualScene };
  });
  ipcMain.handle('luna:get-quiet', (event) => {
    assertPetFrame(event);
    return desktop.windows.snapshot;
  });

  ipcMain.handle('luna:get-settings', (event) => {
    assertAppFrame(event);
    return store.getPublicSettings();
  });

  ipcMain.handle('luna:save-settings', (event, patch: Partial<LunaSettings>) => {
    // The status card can switch between saved providers only.
    if (activePanel(event, 'status') &&
        patch && Object.keys(patch).length === 1 &&
        ['offline', 'gemini-api', 'openai-compat', 'agy-cli'].includes(patch.activeProvider ?? '')) {
      return saveSettingsRuntime({ activeProvider: patch.activeProvider });
    }
    assertSettingsFrame(event);
    return saveSettingsRuntime(patch, true);
  });

  ipcMain.handle('luna:get-timer-theme', event => {
    if (!isTimerFrame(event)) throw Error('请在番茄钟浮窗操作。');
    return store.getSettings().manor?.theme ?? defaultManor.theme;
  });
  ipcMain.handle('luna:set-timer-pinned', (event, pos: { x: number; y: number } | null) => {
    if (!sessionActive() || (!isPetFrame(event) && (!isTimerFrame(event) || pos !== null))) {
      throw new Error('拒绝未授权的番茄钟浮窗请求');
    }
    const sanitized = pos && typeof pos === 'object' && Number.isFinite(pos.x) && Number.isFinite(pos.y)
      ? { x: Math.round(pos.x), y: Math.round(pos.y) }
      : null;
    if (pos !== null && (!sanitized || !Number.isSafeInteger(sanitized.x) || !Number.isSafeInteger(sanitized.y)))
      throw Error('无效的浮窗位置。');
    const current = store.getSettings().appearance;
    saveSettingsRuntime({ appearance: { ...current, miniTimerPinned: sanitized } });
  });

  ipcMain.handle('luna:get-history', (event) => {
    assertChatFrame(event);
    if (!isPetFrame(event) && !activePanel(event, 'chat')) throw Error('请在当前聊天窗口查看记录。');
    return isPetFrame(event) ? petThread(store.threadId) : store.getHistory();
  });
  ipcMain.handle('luna:get-legacy-history', (event) => {
    if (!activePanel(event, 'chat')) throw Error('请在当前聊天窗口查看旧记录。');
    return store.getLegacyHistory();
  });

  function stopMemoryUse() {
    autonomy.interrupt(true);
    journal.cancel();
    scenes.reset();
    providerManager.invalidate();
    remarks.cancel();
    chatContext.clear();
  }

  ipcMain.handle('luna:archive', async (event, action: ArchiveAction) => {
    assertSettingsFrame(event);
    if (!settingsUnlocked()) throw Error('请先解锁。');
    const result = await archive.handle(action);
    assertSettingsFrame(event);
    if (!settingsUnlocked()) throw Error('请重新打开档案迁移。');
    return result;
  });

  ipcMain.handle('luna:journal', async (event, action: JournalAction) => {
    assertSettingsFrame(event);
    if (!settingsUnlocked()) throw new Error('请在解锁后打开手账。');
    try {
      const result = await journal.handle(action);
      assertSettingsFrame(event);
      if (settingsUnlocked()) return result;
    } catch { /* Do not send a database path or service response to the window. */ }
    throw new Error('未能完成手账操作，请重新打开后核对。');
  });

  ipcMain.handle('luna:memories', (event, action: MemoryAction) => {
    assertSettingsFrame(event);
    if (!settingsUnlocked() || !action || typeof action !== 'object')
      throw new Error('请在解锁后打开记忆设置。');
    if (action.type === 'add' && writingPaused(store.getSettings())) throw Error('已暂停新增共同记忆。');
    if (action.type !== 'list') stopMemoryUse();
    try {
      const result = companion.manage(action);
      if (action.type !== 'list' && action.type !== 'add') journalChanged();
      return result;
    }
    catch { throw new Error('未能处理共同记忆，请检查权限、内容和本地存储。'); }
  });

  ipcMain.handle('luna:clear-history', (event, threadId: string, forgetMemory?: boolean) => {
    if (!activePanel(event, 'chat')) throw Error('请在当前聊天窗口操作。');
    if (forgetMemory === true) {
      if (threadId !== store.threadId || desktop.windows.snapshot.locked ||
          panels?.kindForEvent(event) !== 'chat' || !panels.getVisibility().chat)
        throw new Error('请在当前聊天窗口操作。');
      stopMemoryUse();
      try { companion.eraseThread(threadId); journalChanged(); }
      catch { throw new Error('未能清除关联记忆，已保留聊天记录。'); }
    }
    return clearPanelHistory(store, threadId, resetChat, sendToMain);
  });

  ipcMain.handle('luna:send-chat', async (event, payload: ChatSendPayload) => {
    assertChatFrame(event);
    const temporary = payload?.temporary === true;
    if (store.getSettings().guide?.temporary && !temporary) throw Error('请先进入临时聊天。');
    const detached = panels?.kindForEvent(event) === 'chat';
    if (!payload || typeof payload.text !== 'string' || typeof payload.requestId !== 'string' ||
        !payload.requestId || payload.requestId.length > 128 ||
        [payload.temporary, payload.noMemory, payload.readMemory].some(v => v !== undefined && typeof v !== 'boolean') ||
        !canAttach(event))
      throw new Error('请重新打开聊天窗口。');
    const privacy = temporary ? { temporary } : {};
    if (payload.threadId !== store.threadId || activeChat) throw new Error('当前对话已变更或仍在回复。');
    autonomy.interrupt();
    remarks.cancel();
    const settings = store.getSettings();
    const createdAt = Date.now();
    const started: ChatStartedEvent = {
      ...privacy,
      requestId: payload.requestId,
      threadId: payload.threadId,
      text: payload.text,
      imageDataUrl: payload.imageDataUrl,
      provider: settings.activeProvider,
      createdAt,
    };
    activeChat = {
      ...privacy,
      requestId: payload.requestId,
      threadId: payload.threadId,
      provider: settings.activeProvider,
      userMessage: {
        ...privacy,
        id: 'user-' + payload.requestId,
        role: 'user',
        text: payload.text,
        imageDataUrl: payload.imageDataUrl,
        provider: settings.activeProvider,
        createdAt,
      },
      streamingText: '',
      usingFallback: false,
      mood: 'thinking',
    };
    invalidateAttachments();
    if (!temporary || !detached) sendToMain('luna:chat-started', { ...started, imageDataUrl: undefined });
    if (!temporary || detached) panels?.broadcast('luna:chat-started', started, ['chat']);

    await providerManager.streamReply(payload, (streamEvt) => {
      if (activeChat && activeChat.requestId === streamEvt.requestId) {
        if (streamEvt.type === 'fallback') {
          activeChat.streamingText = '';
          activeChat.usingFallback = true;
        } else if (streamEvt.type === 'mood' && streamEvt.mood) {
          activeChat.mood = streamEvt.mood;
        } else if (streamEvt.type === 'delta' && streamEvt.delta) {
          activeChat.streamingText += streamEvt.delta;
        } else if (streamEvt.type === 'done' || streamEvt.type === 'error') {
          activeChat = null;
        }
      }
      if (streamEvt.type === 'done' && !temporary && !payload.noMemory &&
          !privateTurn.test(payload.text.normalize('NFKC'))) {
        scenes.chat();
        if (payload.text.trim().length >= 6 && memoryAccess(store.getSettings(), 'chat').perceive)
          autonomy.signal('chat');
      }
      if (!temporary || !detached) sendToMain('luna:chat-stream', streamEvt);
      if (!temporary || detached) panels?.broadcast('luna:chat-stream', streamEvt, ['chat']);
    });
  });

  ipcMain.handle('luna:abort-chat', (event, requestId: string) => {
    assertChatFrame(event);
    providerManager.abort(requestId);
  });

  ipcMain.handle('luna:check-provider-health', (event, draft: LunaSettings) => {
    assertSettingsFrame(event);
    return providerManager.checkHealth(store.resolveDraftSettings(draft));
  });
  ipcMain.handle('luna:list-models', (event, draft: LunaSettings) => {
    assertSettingsFrame(event);
    return providerManager.listModels(store.resolveDraftSettings(draft));
  });

  ipcMain.handle('luna:get-agy-usage', async (event) => {
    if (panels?.kindForEvent(event) !== 'status' || !panels.getVisibility().status ||
        !panels.getWindow('status')?.isVisible() || desktop.windows.snapshot.locked || desktop.windows.snapshot.suspended)
      throw new Error('请在状态面板操作。');
    const request = ++usageRequest;
    const result = await providerManager.getAgyUsage();
    if (!activePanel(event, 'status')) throw Error('请在状态面板操作。');
    if (request !== usageRequest) return { available: false, summaryText: '额度查询已更新，请重新刷新', updatedAt: Date.now() };
    const pulses = workSignals.refresh(result);
    if (pulses.length) broadcastPlatformStatus(pulses);
    return result;
  });

  ipcMain.handle('luna:get-platform-status', (event) => {
    assertAppFrame(event);
    return getPlatformSnapshot();
  });

  ipcMain.on('luna:open-panel', (event, kind: unknown, opts?: { pendingQuote?: string | null; openJournal?: boolean }) => {
    if (isTimerFrame(event)) {
      if (kind === 'status' && !desktop.windows.snapshot.locked && !desktop.windows.snapshot.suspended)
        openDetachedPanel('status');
      return;
    }
    if (!sessionActive() || !isAppFrame(event) || !isPanelKind(kind)) return;
    // Screenshots only enter through the dedicated, session-checked capture path.
    openDetachedPanel(kind, opts && {
      ...(typeof opts.pendingQuote === 'string' ? { pendingQuote: opts.pendingQuote } : {}),
      openJournal: opts.openJournal === true,
    });
  });

  ipcMain.on('luna:toggle-panel', (event, kind: unknown) => {
    if (!sessionActive() || !isAppFrame(event) || !isPanelKind(kind)) return;
    panels?.toggle(kind);
  });

  ipcMain.on('luna:close-self-panel', (event) => {
    const kind = panels?.kindForEvent(event);
    if (!kind) return;
    panels?.hide(kind);
  });

  ipcMain.on('luna:move-panel-by', (event, delta: WindowMoveDelta) => {
    const kind = panels?.kindForEvent(event);
    if (!kind || !delta) return;
    panels?.moveBy(kind, delta.dx, delta.dy);
  });

  ipcMain.on('luna:commit-panel-position', (event) => {
    const kind = panels?.kindForEvent(event);
    if (!kind) return;
    panels?.commitPosition(kind);
    desktop.windows.refresh();
  });

  ipcMain.handle('luna:get-panel-bootstrap', (event, requested: unknown): PanelBootstrap => {
    const kind = panels?.kindForEvent(event);
    if (!kind || (requested !== undefined && requested !== kind)) {
      throw new Error('拒绝未授权的面板初始化请求');
    }
    return panelBootstrap(kind, panels?.getVisibility()[kind] ?? true, store.getPublicSettings(), {
      chat: () => {
        if (!activePanel(event, 'chat'))
          return { history: petThread(''), pendingImage: null, activeChat: null };
        const quote = pendingQuote, image = pendingImage;
        pendingQuote = pendingImage = null;
        return { history: store.getHistory(), pendingImage: image, pendingQuote: quote, activeChat: activeChat?.temporary ? null : activeChat };
      },
      status: () => ({ platformStatus: getPlatformSnapshot(), recentEvents: sessionActive() ? recentEvents.slice() : [], motionState: lastMotionState }),
      settings: () => {
        const openJournal = pendingOpenJournal, openBudget = pendingOpenBudget;
        pendingOpenJournal = false;
        pendingOpenBudget = false;
        return openJournal ? { openJournal: true } : openBudget ? { openBudget: true } : {};
      },
    });
  });

  ipcMain.on('luna:chat-pet', (event, data) => {
    if (isPetFrame(event) && contextAvailable()) {
      chatContext.pet(store.getSettings(), data);
      scenes.touch(data);
    }
  });
  ipcMain.on('luna:remark-shown', (event, text, scene) => {
    if (!isPetFrame(event) || !contextAvailable() || typeof text !== 'string' || !text || text.length > 160 ||
        !['idle', 'companion', 'work', 'game', 'video', 'music'].includes(scene)) return;
    remarks.shown(text, scene);
    chatContext.displayed(store.getSettings(), text, scene);
  });
  ipcMain.on('luna:report-motion-state', (event, state: MotionState) => {
    if (!isPetFrame(event)) return;
    lastMotionState = state;
    panels?.broadcast('luna:motion-state-changed', state, ['status']);
  });

  // Keep the same character centre during framing and scale changes.
  ipcMain.on('luna:panel-side', (event, side: PanelSide) => {
    if (isPetFrame(event) && (side === 'left' || side === 'right')) petSide = side;
  });

  ipcMain.on('luna:pet-menu', (event, busy, side: PanelSide, shortcut?: unknown) => {
    const win = mainWindow;
    if (!win || !isPetFrame(event) || !sessionActive()) return;
    if (side === 'left' || side === 'right') petSide = side;
    const act = (id: string) => {
      if (win.isDestroyed() || !sessionActive()) return;
      if (id === 'budget') return openBudget();
      const choice = furnitureAction(id);
      if (choice) {
        const s = store.getSettings();
        if (busy || s.appearance.framing !== 'full' || !contextAvailable()) return;
        if (Object.hasOwn(furnitureNames, choice)) {
          saveSettingsRuntime({ furniture: { ...s.furniture, mode: choice as FurnitureMode, enabled: true } });
        } else win.webContents.send('luna:pet-action', id);
        return;
      }
      if (id === 'schedule') {
        if (store.getSettings().watchers.scheduleEnabled) { schedule.requestOpen(); openDetachedPanel('status'); }
        return;
      }
      if (id === 'quit') return requestGracefulQuit();
      if (id === 'hide-hour') {
        remarks.cancel();
        desktop.windows.hideForHour(refreshTrayMenu);
        return;
      }
      if (id === 'toggle-ai') {
        const { activeProvider, remarks: current } = store.getSettings();
        if (activeProvider !== 'offline') saveSettingsRuntime({ remarks: { ...current, online: !current.online } });
        return;
      }
      if (id === 'toggle-lines') {
        update({ motionLines: store.getSettings().appearance.motionLines === false });
        return;
      }
      if (id === 'toggle-quiet') {
        const w = store.getSettings().watchers;
        saveSettingsRuntime({ watchers: { ...w, quietMode: !w.quietMode } });
        return;
      }
      if (id === 'journal') {
        openDetachedPanel('settings', { openJournal: true });
        return;
      }
      if (id === 'hide') { setPetVisible(false); return; }
      if (id === 'settings') {
        openDetachedPanel('settings');
      } else if (id === 'chat') {
        panels?.toggle('chat');
      } else win.webContents.send('luna:pet-action', id);
    };
    const update = (patch: Partial<LunaSettings['appearance']>) => {
      const s = store.getSettings();
      const appearance = { ...s.appearance, ...patch };
      saveSettingsRuntime({ appearance, ...(patch.posture && { furniture: { ...s.furniture, mode: 'free' } }) });
    };
    const select = (choice?: ManualScene) => {
      manualScene = choice;
      publishEntertainment();
    };
    if (lastMotionState === 'fallback' && shortcut === undefined) {
      const items = fallbackMenu(act, store.getSettings());
      items.splice(2, 0, ...focusItems());
      Menu.buildFromTemplate(items).popup({ window: win });
      return;
    }
    if (shortcut !== undefined) return petShortcut(shortcut, busy === true, act, update, select,
      headphones => saveSettingsRuntime({ entertainment: { ...store.getSettings().entertainment, headphones } }));
    const items = petMenu(store.getSettings().appearance, busy === true, act, update,
      { settings: store.getSettings() });
    items.splice(2, 0, entertainmentMenu(manualScene, store.getSettings().entertainment, select, headphones => {
      saveSettingsRuntime({ entertainment: { ...store.getSettings().entertainment, headphones } });
    }), ...focusItems());
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  ipcMain.handle('luna:get-sprite-manifest', (event) => {
    assertPetFrame(event);
    return buildSpriteManifest();
  });

  ipcMain.handle('luna:open-bridge-plugin-folder', async (event) => {
    assertSettingsFrame(event);
    await shell.openPath(resolveBridgePluginDir());
  });

  function canAttach(event: Electron.IpcMainInvokeEvent) {
    if (desktop.windows.snapshot.locked || desktop.windows.snapshot.suspended || activeChat) return false;
    return isPetFrame(event) ? mainWindow?.isVisible() :
      panels?.kindForEvent(event) === 'chat' && panels.getVisibility().chat && panels.getWindow('chat')?.isVisible();
  }
  async function readAttachment(event: Electron.IpcMainInvokeEvent, read: () => Promise<string | null>) {
    if (!canAttach(event)) return null;
    const version = store.generationVersion, ticket = attachmentEpoch;
    const image = await read().catch(() => null);
    return ticket === attachmentEpoch && version === store.generationVersion && canAttach(event) ? image : null;
  }
  ipcMain.handle('luna:capture-screen', event =>
    activePanel(event, 'chat') ? readAttachment(event, capturePrimaryScreen) : null);
  ipcMain.handle('luna:read-clipboard-image', event =>
    activePanel(event, 'chat') ? readAttachment(event, readClipboardImage) : null);
  ipcMain.handle('luna:request-pet-capture', async event => {
    if (!isPetFrame(event) || !canAttach(event) || !panels) return false;
    if (panels.getVisibility().chat) {
      // An open composer knows its privacy mode. Let it own the capture and the cancellation.
      if (panels.getWindow('chat')?.isVisible()) panels.broadcast('luna:pet-capture', undefined, ['chat']);
      return false;
    }
    const image = await readAttachment(event, capturePrimaryScreen);
    if (!image || panels.getVisibility().chat) return false;
    openDetachedPanel('chat', { pendingImage: image });
    return true;
  });

  ipcMain.on('luna:set-ignore-mouse', (event, ignore: boolean) => {
    if (!isPetFrame(event) || !mainWindow || mainWindow.isDestroyed()) return;
    petPointer?.input(ignore === true);
  });

  ipcMain.on('luna:move-window-by', (event, delta: WindowMoveDelta) => {
    if (!isPetFrame(event) || !mainWindow || mainWindow.isDestroyed() || !delta) return;
    if (process.platform === 'win32') {
      // Electron screen coordinates and pointer events are in logical pixels.
      // Use the event's point, even if the cursor has moved on before IPC runs.
      petDrag.moveWithCursor(mainWindow, delta.cursor ?? screen.getCursorScreenPoint(), undefined, delta.grab);
    } else {
      petDrag.move(mainWindow, delta.dx, delta.dy);
    }
  });

  ipcMain.handle('luna:get-window-bounds', (event, dropped?: boolean) => {
    assertPetFrame(event);
    if (!mainWindow || mainWindow.isDestroyed()) {
      const workArea = screen.getPrimaryDisplay().workArea;
      return { x: 0, y: 0, width: STAGE_WIDTH, height: STAGE_HEIGHT, workArea };
    }
    // Menus and the timer also read the bounds. Only the owner's release
    // completes a drag. Do not resample the cursor or move the window here.
    if (dropped !== true) return desktopBounds(mainWindow);
    petDrag.reset();
    const committed = rememberStage(mainWindow);
    desktop.windows.refresh();
    return committed;
  });

  ipcMain.on('luna:hide-window', (event) => {
    if (!isPetFrame(event)) return;
    setPetVisible(false);
  });

  ipcMain.on('luna:quit-app', (event) => {
    if (!isPetFrame(event)) return;
    requestGracefulQuit();
  });
}

// Set the portable directory before taking the lock. Only its owner may
// complete a previously approved migration, before Electron opens Local State.
const gotLock = preparePortableStartup() && app.requestSingleInstanceLock();
if (!gotLock || !finishPortableMigration()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    restorePet();
  });

  app.whenReady().then(async () => {
    if (await maybeMigrateLegacyUserData()) return;
    restrictBrowserPermissions(session.defaultSession);
    try { store = new LunaStore(); }
    catch {
      dialog.showErrorBox('露娜桌宠 · 本地资料未能安全打开',
        '请保留原资料，退出其他露娜程序，检查文件占用、写入权限和可用空间后重试。若资料损坏，请从备份恢复。');
      app.quit();
      return;
    }
    if (store.getSettings().appearance.autoStart) syncAutoStart(true);
    // No file or history scan until an authorized source actually needs storage.
    memory = new SharedMemory(store.getMemoryPath(), source => memoryAccess(store.getSettings(), source));
    memory.onJournalPruned = journalChanged;
    companion = new MemoryCompanion(memory, Date.now,
      ref => schedule.hasPlan(item => scheduleRef(item) === ref));
    scenes = new SceneMemory(memory, () => store.getSettings(), contextAvailable);
    const portableAgy = process.platform === 'win32'
      ? path.join(app.getAppPath(), 'tools', 'agy', 'bin', 'agy.exe')
      : undefined;
    providerManager = new ProviderManager(store, portableAgy, (settings, question) => contextAvailable()
      ? chatContext.prompt(settings, question, () => ({
        codex: codexWatcher, antigravity: antigravityWatcher,
        focus: focusTimer.snapshot, motion: lastMotionState,
        media: { signal: desktop.entertainment, manual: manualScene },
      })) : '', companion);
    watcherBus = new WatcherBus();
    const reminderContext = () => [
      desktop.windows.snapshot,
      !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible(),
      Object.values(panels?.getVisibility() ?? {}).some(Boolean),
    ] as const;
    remarks = registerRemarks(ipcMain, store, {
      pet: event => sessionActive() && !!isPetFrame(event),
      chat: event => {
        if (!activePanel(event, 'chat')) throw Error('请在当前聊天窗口查看记录。');
      },
      overview: event => !!activePanel(event, 'settings'),
      status: event => !!activePanel(event, 'status'),
      preview: () => {
        const state = codexWatcher.getStatus();
        if (!state.connected) return;
        const active = state.tasks?.filter(t => t.state === 'running' || t.state === 'waiting') ?? [];
        if (active.length === 1 && active[0].state === 'running')
          return { goal: codexWatcher.taskHint(), step: codexWatcher.stepHint() };
        if (!active.length && state.workEvent) return codexWatcher.recentWork(state.workEvent.id);
      },
      context: (scene, settings, ticket) => remarkContext(scene, settings, { signal: desktop.entertainment, manual: manualScene },
        codexWatcher, antigravityWatcher, ticket),
      onGenerated: (text, scene, context) => chatContext.generated(store.getSettings(), text, scene, context),
      generate: (settings, request, signal, job) => providerManager.sendRemark(settings, request, signal, job),
      allowed: () => !activeChat && canOfferReminder(...reminderContext()) && !isFocusing(focusTimer.snapshot),
      changed: () => {
        sendToMain('luna:remarks-changed', undefined);
        panels?.broadcast('luna:remarks-changed', undefined, ['chat']);
      },
    });
    schedule = new ScheduleWatcher(store, powerMonitor, (revision, cue) => {
      panels?.broadcast('luna:schedule-changed', revision, ['status']);
      if (!schedule.hasPending()) sendToMain('luna:schedule-cleared', revision);
      if (cue && canOfferReminder(...reminderContext())) {
        autonomy?.interrupt();
        if (memoryAccess(store.getSettings(), 'schedule').perceive) autonomy?.signal('occasion');
        sendToMain('luna:schedule-cue', cue);
      }
    }, (before, after) => {
      try {
        scenes.schedule(before, after);
        if (before) {
          companion.scheduleChanged();
          journalChanged();
        }
      } catch {
        // If a removal failed, do not keep sharing a potentially stale plan.
        memory.close();
        companion.invalidate();
      }
    });
    const clockCare = new ClockCareWatcher(
      watcherBus,
      () => store.getSettings(),
      () => schedule.near(),
      ({ repeated, timeText }) => remarks.requestLateNight(repeated, timeText),
    );
    desktop = createDesktopSensing({
      syncTimer: () => timerWindow?.refreshVisibility(),
      power: powerMonitor,
      preferences: () => store.getSettings().watchers,
      entertainmentPreferences: () => store.getSettings().entertainment,
      entertainment: signal => {
        scenes.entertainment(signal);
        publishEntertainment(signal);
      },
      updateTray: refreshTrayMenu,
      mediaCue: cue => { if (!manualScene || !cue.listen) sendToMain('luna:media-cue', cue); },
      sceneCue: cue => sendToMain('luna:scene-cue', cue),
      pet: () => mainWindow,
      petArea: bounds => actorArea(bounds, store.getSettings().appearance),
      panels: () => panels,
      physicalPoint: point => screen.dipToScreenPoint(point),
      publish: snapshot => {
        if (snapshot.returned) autonomy?.signal('return');
        if (snapshot.manual || snapshot.locked || snapshot.suspended || snapshot.away || snapshot.foreground) {
          autonomy?.interrupt(snapshot.locked || snapshot.suspended);
          asahiToss?.cancel();
          journal?.cancel();
          if (snapshot.manual) scenes.reset();
          else scenes.softReset();
          if (snapshot.locked || snapshot.suspended) {
            archive?.cancel();
            if (activeChat?.temporary) providerManager.abort(activeChat.requestId);
            schedule?.cancelOpen();
            invalidateAttachments();
          }
          remarks.cancel();
          chatContext.clear();
        }
        petPointer?.sync();
        clockCare.setQuiet(snapshot);
        panels?.broadcast('luna:quiet-changed', {
          revision: snapshot.revision, manual: false, locked: snapshot.locked, suspended: snapshot.suspended,
        }, ['chat', 'settings', 'status']);
        sendToMain('luna:quiet-changed', snapshot);
        refreshTrayMenu();
      },
    });

    focusTimer = new FocusTimer(store, update => {
      if (update.cue === 'focusEnd') scenes.focusEnd();
      clockCare.setFocus(update.snapshot);
      sendToMain('luna:focus-changed', focusForPet(update, ...reminderContext(), schedule.near()));
      if (isFocusing(update.snapshot)) {
        autonomy?.interrupt();
        journal?.cancel();
        remarks.cancel();
      }
      panels?.broadcast('luna:focus-changed', { snapshot: update.snapshot, issuedAt: update.issuedAt }, ['status']);
      const timerWin = timerWindow?.getWindow();
      if (timerWin && !timerWin.isDestroyed()) {
        timerWin.webContents.send('luna:focus-changed', { snapshot: update.snapshot, issuedAt: update.issuedAt });
      }
      syncFloatingTimer();
      refreshTrayMenu();
    }, powerMonitor);
    watcherBus.register(schedule);
    watcherBus.register(focusTimer);
    clockCare.setFocus(focusTimer.snapshot);
    const isActivelyWorking = (w: { getStatus(): { state: string; tasks?: { state: string; waitingKind?: string }[] } }) => {
      const st = w.getStatus();
      if (st.state === 'running') return true;
      if (st.state === 'waiting') {
        const tasks = st.tasks ?? [];
        return tasks.some(t => t.state === 'running' || (t.state === 'waiting' && t.waitingKind !== 'quiet'));
      }
      return false;
    };
    journal = new Journal(store, memory, providerManager,
      manual => !activeChat && contextAvailable() && !isFocusing(focusTimer.snapshot) && !schedule.near() &&
        (manual ? settingsUnlocked() : !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() &&
          !gameActive && ![codexWatcher, antigravityWatcher].some(isActivelyWorking)),
      ref => schedule.hasPlan(item => scheduleRef(item) === ref), () => {
        journalChanged();
        autonomy?.signal('journal');
      }, Date.now, {
        metaFile: path.join(path.dirname(store.getMemoryPath()), 'journal-meta.json'),
        onAutoWritten: () => {
          journalChanged();
          if (contextAvailable() && store.getSettings().appearance.motionLines !== false) {
            watcherBus.publish({
              source: 'clock-care',
              status: 'notice',
              title: '露娜的手账',
              moodHint: 'idle',
              bubbleText: '刚才顺手记了一页手账，等你有空再翻吧。',
              priority: 'low',
              timestamp: Date.now(),
            });
          }
        },
      });
    autonomy = new Autonomy(store, memory, providerManager, () => {
      const media = desktop.entertainment;
      return !activeChat && !manualScene && !media.music && !media.video && !media.game &&
        canOfferReminder(...reminderContext()) && !isFocusing(focusTimer.snapshot) && !schedule.near() &&
        lastMotionState === 'idle' && ![codexWatcher, antigravityWatcher].some(w =>
          ['running', 'waiting'].includes(w.getStatus().state));
    }, remarks.reserveChoice, cue => sendToMain('luna:life-cue', cue), Date.now, Math.random,
      seed => journal?.recordUnsaid(seed));
    archive = new ArchiveVault(memory, {
      dir: path.dirname(store.getMemoryPath()),
      get: () => store.getSettings(),
      save: patch => { saveSettingsRuntime(patch); },
      ready: () => settingsUnlocked() && !activeChat,
      stop() {
        journal.cancel();
        providerManager.invalidate();
        autonomy.interrupt(true);
        remarks.cancel();
        chatContext.clear();
        companion.invalidate();
        scenes.reset();
      },
      restored: journalChanged,
      protect(text) {
        if (!safeStorage.isEncryptionAvailable()) throw Error();
        return safeStorage.encryptString(text);
      },
      unlock(data) {
        if (!safeStorage.isEncryptionAvailable()) throw Error();
        return safeStorage.decryptString(data);
      },
      async pick(save) {
        const owner = panels?.getWindow('settings');
        if (!owner || !settingsUnlocked()) return;
        const filters = [{ name: '樱屋敷加密档案', extensions: ['luna'] }];
        if (save) {
          const result = await dialog.showSaveDialog(owner, { filters, title: '导出加密档案', defaultPath: '露娜的档案.luna' });
          return result.canceled ? undefined : result.filePath;
        }
        const result = await dialog.showOpenDialog(owner, { filters, title: '预览加密档案', properties: ['openFile'] });
        return result.canceled ? undefined : result.filePaths[0];
      },
    });
    store.withArchiveChange = (restriction, save) => archive.withSettingsChange(restriction, save);
    store.withMemoryRetention = (next, save) => memory.withRetention(next.memoryPolicy, save);
    registerAssetProtocol();
    registerIpcHandlers();

    mainWindow = createMainWindow();
    asahiToss = new AsahiTossController({
      BrowserWindow,
      screen,
      preloadPath: path.join(__dirname, '../preload/index.cjs'),
      rendererFile,
      devServerUrl,
      getOwnerWindow: () => mainWindow,
      onDone: done => sendToMain('luna:asahi-toss-done', done),
      onCancelled: id => sendToMain('luna:asahi-toss-cancelled', id),
    });
    panels = createPanelManager({
      BrowserWindow,
      screen,
      preloadPath: path.join(__dirname, '../preload/index.cjs'),
      rendererFile,
      devServerUrl,
      getOwnerBounds: () => (mainWindow && !mainWindow.isDestroyed()
        ? actorArea(mainWindow.getBounds(), store.getSettings().appearance) : null),
      getAlwaysOnTop: () => store.getSettings().appearance.alwaysOnTop,
      onVisibilityChange: (visibility) => {
        chatVisibilityChanged(visibility.chat);
        if (!visibility.settings) {
          pendingOpenJournal = pendingOpenBudget = false;
          archive.cancel();
        }
        journal.visibility(visibility.settings, Object.values(visibility).some(Boolean));
        if (!visibility.chat && activeChat?.temporary) providerManager.abort(activeChat.requestId);
        if (!visibility.status) schedule?.cancelOpen();
        if (Object.values(visibility).some(Boolean)) {
          autonomy.interrupt();
          remarks.cancel();
        }
        sendToMain('luna:panels-changed', visibility);
      },
    });
    timerWindow = new TimerWindowController({
      preloadPath: path.join(__dirname, '../preload/index.cjs'),
      rendererFile,
      devServerUrl,
      canShow: bounds => desktop.windows.canShowTimer(bounds),
      onMoved: pos => {
        if (!store.getSettings().appearance.miniTimerPinned) return;
        if (!store.saveTimerPosition(pos) && contextAvailable() && tray && !tray.isDestroyed()) {
          tray.displayBalloon({ title: '番茄钟位置未保存', content: '请检查程序目录是否可写。' });
        }
      },
    });
    trayYield.register({
      id: 'floating-timer',
      isAlive: () => !!timerWindow?.getWindow(),
      isVisible: () => !!timerWindow?.getWindow()?.isVisible(),
      getBounds: () => timerWindow?.getWindow()?.getBounds() ?? { x: 0, y: 0, width: 0, height: 0 },
      wantsAlwaysOnTop: () => store.getSettings().appearance.alwaysOnTop,
      topmostLevel: () => 'pop-up-menu',
      setAlwaysOnTop: (onTop, level) => timerWindow?.getWindow()?.setAlwaysOnTop(onTop, level),
      setOpacity: opacity => timerWindow?.getWindow()?.setOpacity(opacity),
      setClickThroughYield: yielding => timerWindow?.setYielding(yielding),
    });
    syncFloatingTimer();
    desktop.start(watcherBus);
    setupTray();
    const fitDisplay = () => {
      petDrag.reset();
      trayYield.restoreAll();
      if (mainWindow && !mainWindow.isDestroyed()) fitStage(mainWindow);
      panels?.fitToDisplays();
      timerWindow?.rescue();
      desktop.windows.refresh();
    };
    screen.on('display-added', fitDisplay);
    screen.on('display-removed', fitDisplay);
    screen.on('display-metrics-changed', fitDisplay);
    reserveHotkey(store.getSettings().appearance.globalHotkey)?.(true);
    watchSpritesDirectory();

    watcherBus.onEvent((watcherEvent) => {
      recentEvents = [watcherEvent, ...recentEvents].slice(0, 12);
      sendToMain('luna:watcher-event', watcherEvent);
      panels?.broadcast('luna:watcher-event', watcherEvent, ['status']);
    });

    codexWatcher = new CodexWatcher(
      watcherBus,
      () => store.getSettings(),
      (_, pulses) => broadcastPlatformStatus(workSignals.watcher('codex', pulses)),
    );
    antigravityWatcher = new AntigravityWatcher(
      watcherBus,
      () => store.getSettings(),
      (_, pulses) => broadcastPlatformStatus(workSignals.watcher('antigravity', pulses)),
      () => store.getBridgeToken(),
      port => {
        if (port === undefined) clearBridgeRuntimePointer();
        else syncBridgeRuntimePointer(true, store.getDataDir(), port);
      },
    );

    watcherBus.register(clockCare);
    watcherBus.register(codexWatcher);
    watcherBus.register(antigravityWatcher);
    journal.configure();
    autonomy.configure();
  }).catch((err) => {
    console.error('[Sakurakoji_Luna_Pet] startup failed:', err);
    app.quit();
  });

  app.on('before-quit', () => {
    trayYield.restoreAll();
    antigravityWatcher?.stop();
    clearBridgeRuntimePointer();
    timerWindow?.destroy();
    timerWindow = null;
    asahiToss?.destroy();
    tray?.destroy();
    tray = null;
    archive?.close();
    autonomy?.close();
    journal?.close();
    petPointer?.stop();
    remarks?.dispose();
    providerManager?.close();
    memory?.close();
    desktop?.windows.stop();
    panels?.destroyAll();
  });

  app.on('will-quit', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (store) rememberStage(mainWindow);
    }
    panels?.destroyAll();
    globalShortcut.unregisterAll();
    watcherBus?.stopAll();
    spriteWatcher?.close();
  });

  app.on('window-all-closed', () => {
    // Keep alive in tray on Windows unless explicitly quit
  });
}
