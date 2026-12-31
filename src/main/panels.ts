// SPDX-License-Identifier: MPL-2.0
import { fromAppWindow, loadAppWindow } from './window-security';
import type {
  BrowserWindow as ElectronBrowserWindow,
  IpcMainEvent,
  IpcMainInvokeEvent,
  Point,
  Rectangle,
  Screen,
  Session,
} from 'electron';
import type { PanelKind, PanelVisibility } from '../shared/types';

export const PANEL_KINDS: readonly PanelKind[] = ['chat', 'status', 'settings'] as const;

export const PANEL_SPECS: Record<PanelKind, { width: number; height: number; title: string }> = {
  settings: { width: 944, height: 692, title: '露娜偏好设置' },
  chat: { width: 470, height: 620, title: '与露娜对话' },
  status: { width: 390, height: 580, title: '露娜状态概览' },
};

export interface PanelManagerDeps {
  BrowserWindow: typeof ElectronBrowserWindow;
  screen: Screen;
  preloadPath: string;
  rendererFile: string;
  devServerUrl?: string;
  session?: Session;
  offscreen?: boolean;
  getOwnerBounds: () => Rectangle | null;
  getAlwaysOnTop: () => boolean;
  onVisibilityChange?: (visibility: PanelVisibility) => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return hi < lo ? lo : Math.max(lo, Math.min(hi, v));
}

// Hold one logical rectangle throughout the drag. Repeated getPosition /
// setPosition round trips can grow frameless windows at fractional DPI.
type DragWindow = Pick<ElectronBrowserWindow, 'getBounds' | 'setBounds'>;
export class WindowDrag {
  private target?: Rectangle;
  private window?: DragWindow;
  private anchorWin?: Rectangle;
  private anchorCursor?: Point;

  move(win: DragWindow, dx: number, dy: number, size?: Pick<Rectangle, 'width' | 'height'>) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return;
    const previous = this.window === win && this.target ? this.target : { ...win.getBounds(), ...size };
    const x = previous.x + dx, y = previous.y + dy;
    if (Math.abs(x) > 1_000_000 || Math.abs(y) > 1_000_000) return;
    this.window = win;
    this.target = { x, y, width: previous.width, height: previous.height };
    if (Math.round(previous.x) !== Math.round(x) || Math.round(previous.y) !== Math.round(y))
      win.setBounds({ ...this.target, x: Math.round(x), y: Math.round(y) }, false);
  }

  moveWithCursor(win: DragWindow, cursor: Point, size?: Pick<Rectangle, 'width' | 'height'>, grab?: Point) {
    if (!Number.isFinite(cursor?.x) || !Number.isFinite(cursor?.y)) return;
    if (grab || this.window !== win || !this.anchorWin || !this.anchorCursor) {
      const start = { ...win.getBounds(), ...size };
      if (grab && (!Number.isFinite(grab.x) || !Number.isFinite(grab.y) ||
          grab.x < 0 || grab.x > start.width || grab.y < 0 || grab.y > start.height)) return;
      this.window = win;
      this.anchorWin = start;
      // The first move already travelled beyond the tap threshold. Anchor to
      // the original client point, even if only one move reached the process.
      this.anchorCursor = grab ? { x: start.x + grab.x, y: start.y + grab.y } : { ...cursor };
      this.target = { ...this.anchorWin };
      if (!grab) return;
    }
    const x = Math.round(this.anchorWin.x + (cursor.x - this.anchorCursor.x));
    const y = Math.round(this.anchorWin.y + (cursor.y - this.anchorCursor.y));
    if (Math.abs(x) > 1_000_000 || Math.abs(y) > 1_000_000) return;
    const prev = this.target ?? this.anchorWin;
    if (Math.round(prev.x) !== x || Math.round(prev.y) !== y) {
      this.target = { x, y, width: this.anchorWin.width, height: this.anchorWin.height };
      win.setBounds(this.target, false);
    }
  }

  reset() {
    this.window = this.target = this.anchorWin = this.anchorCursor = undefined;
  }

  finish(win: DragWindow): Rectangle {
    const target = this.window === win ? this.target : undefined;
    this.reset();
    return target ? { ...target, x: Math.round(target.x), y: Math.round(target.y) } : win.getBounds();
  }
}

function fitSize(size: Pick<Rectangle, 'width' | 'height'>, workArea: Rectangle) {
  return {
    width: Math.min(size.width, Math.max(1, workArea.width - 16)),
    height: Math.min(size.height, Math.max(1, workArea.height - 16)),
  };
}

export function computeInitialBounds(
  kind: PanelKind,
  ownerBounds: Rectangle | null,
  workArea: Rectangle,
): Rectangle {
  const { width, height } = fitSize(PANEL_SPECS[kind], workArea);

  if (kind === 'settings' || !ownerBounds) {
    const x = Math.round(workArea.x + (workArea.width - width) / 2);
    const y = Math.round(workArea.y + (workArea.height - height) / 2);
    return {
      x: clamp(x, workArea.x, workArea.x + workArea.width - width),
      y: clamp(y, workArea.y, workArea.y + workArea.height - height),
      width,
      height,
    };
  }

  const ownerCenterX = ownerBounds.x + ownerBounds.width / 2;
  const workCenterX = workArea.x + workArea.width / 2;
  const placeLeft = ownerCenterX >= workCenterX;
  const gap = 12;
  const preferredX = placeLeft
    ? ownerBounds.x - width - gap
    : ownerBounds.x + ownerBounds.width + gap;
  const preferredY = ownerBounds.y + ownerBounds.height - height - 16;

  return {
    x: clamp(Math.round(preferredX), workArea.x + 8, workArea.x + workArea.width - width - 8),
    y: clamp(Math.round(preferredY), workArea.y + 8, workArea.y + workArea.height - height - 8),
    width,
    height,
  };
}

export function clampCommittedBounds(bounds: Rectangle, workArea: Rectangle): Rectangle {
  const { width, height } = fitSize(bounds, workArea);
  // Keep at least 120px of the title bar horizontally and 64px vertically reachable.
  const minX = workArea.x - width + Math.min(120, width);
  const maxX = workArea.x + workArea.width - Math.min(120, width);
  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - Math.min(64, height);
  return {
    x: clamp(Math.round(bounds.x), minX, maxX),
    y: clamp(Math.round(bounds.y), minY, maxY),
    width,
    height,
  };
}

export function createPanelManager(deps: PanelManagerDeps) {
  const windows: Partial<Record<PanelKind, ElectronBrowserWindow>> = {};
  const drags: Partial<Record<PanelKind, WindowDrag>> = {};
  const sizes: Partial<Record<PanelKind, { width: number; height: number }>> = {};
  const positions: Partial<Record<PanelKind, { x: number; y: number }>> = {};
  const openFlags: PanelVisibility = { chat: false, status: false, settings: false };
  const readyMap: Partial<Record<PanelKind, boolean>> = {};
  let quitting = false;

  function notifyVisibility(): void {
    deps.onVisibilityChange?.({ ...openFlags });
  }

  function resolveWorkArea(anchor?: Rectangle | null): Rectangle {
    const target = anchor
      ? deps.screen.getDisplayMatching(anchor)
      : deps.screen.getPrimaryDisplay();
    return target.workArea;
  }

  function ensureWindow(kind: PanelKind): ElectronBrowserWindow {
    const existing = windows[kind];
    if (existing && !existing.isDestroyed()) return existing;

    const ownerBounds = deps.getOwnerBounds();
    const saved = positions[kind];
    const spec = PANEL_SPECS[kind];
    const workArea = resolveWorkArea(
      saved ? { x: saved.x, y: saved.y, width: spec.width, height: spec.height } : ownerBounds,
    );
    const initial = saved
      ? clampCommittedBounds({ ...saved, ...fitSize(spec, workArea) }, workArea)
      : computeInitialBounds(kind, ownerBounds, workArea);

    sizes[kind] = { width: initial.width, height: initial.height };
    positions[kind] = { x: initial.x, y: initial.y };
    readyMap[kind] = false;

    const alwaysOnTop = deps.getAlwaysOnTop();
    // Never pass `parent: mainWindow`: on Windows an owned window couples
    // hide/show and z-order to the owner window.
    const win = new deps.BrowserWindow({
      x: initial.x,
      y: initial.y,
      width: initial.width,
      height: initial.height,
      title: spec.title,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: deps.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        ...(deps.session ? { session: deps.session } : {}),
        ...(deps.offscreen ? { offscreen: true, backgroundThrottling: false } : {}),
      },
    });

    if (alwaysOnTop) {
      win.setAlwaysOnTop(true, 'floating');
    }

    win.webContents.once('did-finish-load', () => {
      readyMap[kind] = true;
      if (!win.isDestroyed()) {
        win.webContents.send('luna:panel-visibility', openFlags[kind]);
      }
    });

    win.on('close', (event) => {
      if (!quitting) {
        event.preventDefault();
        hide(kind);
      }
    });

    win.on('closed', () => {
      delete windows[kind];
      delete drags[kind];
      delete readyMap[kind];
      if (openFlags[kind]) {
        openFlags[kind] = false;
        notifyVisibility();
      }
    });

    windows[kind] = win;

    loadAppWindow(win, deps.rendererFile, deps.devServerUrl, { panel: kind });

    return win;
  }

  function showWindow(kind: PanelKind, win: ElectronBrowserWindow): void {
    const saved = positions[kind];
    const size = sizes[kind] ?? { width: PANEL_SPECS[kind].width, height: PANEL_SPECS[kind].height };
    if (saved) {
      const workArea = resolveWorkArea({ x: saved.x, y: saved.y, width: size.width, height: size.height });
      const clamped = clampCommittedBounds({ x: saved.x, y: saved.y, width: size.width, height: size.height }, workArea);
      positions[kind] = { x: clamped.x, y: clamped.y };
      sizes[kind] = { width: clamped.width, height: clamped.height };
      win.setBounds(clamped, false);
    }
    if (deps.getAlwaysOnTop()) {
      win.setAlwaysOnTop(true, 'floating');
    }
    if (!deps.offscreen) {
      win.show();
      win.focus();
    }
  }

  function open(kind: PanelKind): ElectronBrowserWindow {
    const win = ensureWindow(kind);
    const changed = !openFlags[kind];
    openFlags[kind] = true;
    showWindow(kind, win);
    if (readyMap[kind] && !win.isDestroyed()) {
      win.webContents.send('luna:panel-visibility', true);
    }
    if (changed) notifyVisibility();
    return win;
  }

  function hide(kind: PanelKind): void {
    const win = windows[kind];
    if (drags[kind]) commitPosition(kind);
    const changed = openFlags[kind];
    openFlags[kind] = false;
    if (win && !win.isDestroyed()) {
      if (readyMap[kind]) {
        win.webContents.send('luna:panel-visibility', false);
      }
      if (!deps.offscreen && win.isVisible()) {
        win.hide();
      }
    }
    if (changed) notifyVisibility();
  }

  function toggle(kind: PanelKind): boolean {
    // A temporarily withdrawn panel is still open. An explicit shortcut
    // should bring its draft back instead of closing it unseen.
    if (openFlags[kind] && (deps.offscreen || windows[kind]?.isVisible())) {
      hide(kind);
      return false;
    }
    open(kind);
    return true;
  }

  function moveBy(kind: PanelKind, dx: number, dy: number): void {
    const win = windows[kind];
    if (!win || win.isDestroyed() || !openFlags[kind]) return;
    const drag = drags[kind] ??= new WindowDrag();
    drag.move(win, dx, dy, sizes[kind]);
  }

  function commitPosition(kind: PanelKind, fitDisplay = false): void {
    const win = windows[kind];
    if (!win || win.isDestroyed()) return;
    const bounds = drags[kind]?.finish(win) ?? win.getBounds();
    delete drags[kind];
    const size = fitDisplay ? PANEL_SPECS[kind] : sizes[kind] ?? bounds;
    const workArea = resolveWorkArea(bounds);
    const clamped = clampCommittedBounds(
      { x: bounds.x, y: bounds.y, width: size.width, height: size.height },
      workArea,
    );
    positions[kind] = { x: clamped.x, y: clamped.y };
    sizes[kind] = { width: clamped.width, height: clamped.height };
    if (
      clamped.x !== bounds.x ||
      clamped.y !== bounds.y ||
      clamped.width !== bounds.width ||
      clamped.height !== bounds.height
    ) {
      win.setBounds(clamped, false);
    }
  }

  function syncAlwaysOnTop(alwaysOnTop: boolean): void {
    for (const kind of PANEL_KINDS) {
      const win = windows[kind];
      if (win && !win.isDestroyed()) {
        win.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'floating' : 'normal');
      }
    }
  }

  function fitToDisplays(): void {
    for (const kind of PANEL_KINDS) {
      if (windows[kind] && !windows[kind]!.isDestroyed()) {
        commitPosition(kind, true);
      } else if (positions[kind]) {
        const size = sizes[kind] ?? { width: PANEL_SPECS[kind].width, height: PANEL_SPECS[kind].height };
        const workArea = resolveWorkArea({ x: positions[kind]!.x, y: positions[kind]!.y, ...size });
        const clamped = clampCommittedBounds({ x: positions[kind]!.x, y: positions[kind]!.y, ...size }, workArea);
        positions[kind] = { x: clamped.x, y: clamped.y };
      }
    }
  }

  function kindForEvent(event: IpcMainEvent | IpcMainInvokeEvent): PanelKind | null {
    for (const kind of PANEL_KINDS) {
      const win = windows[kind];
      if (fromAppWindow(event, win)) return kind;
    }
    return null;
  }

  function broadcast(channel: string, payload: unknown, targets: readonly PanelKind[] = PANEL_KINDS): void {
    for (const kind of targets) {
      const win = windows[kind];
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  }

  function getWindow(kind: PanelKind): ElectronBrowserWindow | null {
    const win = windows[kind];
    return win && !win.isDestroyed() ? win : null;
  }

  function getVisibility(): PanelVisibility {
    return { ...openFlags };
  }

  function destroyAll(): void {
    quitting = true;
    for (const kind of PANEL_KINDS) {
      const win = windows[kind];
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
      delete windows[kind];
      delete readyMap[kind];
      openFlags[kind] = false;
    }
  }

  return {
    open,
    hide,
    toggle,
    moveBy,
    commitPosition,
    syncAlwaysOnTop,
    fitToDisplays,
    kindForEvent,
    broadcast,
    getWindow,
    getVisibility,
    destroyAll,
  };
}

export type PanelManager = ReturnType<typeof createPanelManager>;
