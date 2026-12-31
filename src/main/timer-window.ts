// SPDX-License-Identifier: MPL-2.0
import { BrowserWindow, screen, type Point, type Rectangle } from 'electron';
import * as path from 'path';
import { loadAppWindow } from './window-security';
import { defaultManor, type Manor } from '../shared/manor';
import { FLOATING_TIMER_WIDTH, FLOATING_TIMER_HEIGHT } from '../shared/mini-timer';

export { FLOATING_TIMER_WIDTH, FLOATING_TIMER_HEIGHT };

export interface TimerWindowHost {
  preloadPath: string;
  rendererFile: string;
  devServerUrl?: string;
  canShow: (bounds: Rectangle) => boolean;
  onMoved?: (pos: Point) => void;
}

export class TimerWindowController {
  private win: BrowserWindow | null = null;
  private yielding = false;
  private wantVisible = false;
  private wantOnTop = true;
  private pos: Point | null = null;
  private theme: Manor['theme'] = defaultManor.theme;
  private positioning = false;

  constructor(private readonly host: TimerWindowHost) {}

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  private clampPos({ x, y }: Point, primary = false): Point {
    const center = { x: Math.round(x + FLOATING_TIMER_WIDTH / 2), y: Math.round(y + FLOATING_TIMER_HEIGHT / 2) };
    // Invalid legacy coordinates must never reach Electron's int32 conversion.
    const valid = [center.x, center.y].every(n => n >= -2147483648 && n <= 2147483647);
    const display = primary || !valid ? screen.getPrimaryDisplay() : screen.getDisplayNearestPoint(center);
    const wa = display.workArea;
    if (!valid) return { x: wa.x, y: wa.y };
    return {
      x: Math.round(Math.max(wa.x, Math.min(x, wa.x + wa.width - FLOATING_TIMER_WIDTH))),
      y: Math.round(Math.max(wa.y, Math.min(y, wa.y + wa.height - FLOATING_TIMER_HEIGHT))),
    };
  }

  private remember(pos: Point) {
    // A failed preference write cannot take the shell down with the timer.
    try { this.host.onMoved?.(pos); } catch { /* Keep the position in this session. */ }
  }

  private ensureWindow(pos: Point): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: FLOATING_TIMER_WIDTH,
      height: FLOATING_TIMER_HEIGHT,
      x: pos.x,
      y: pos.y,
      frame: false,
      transparent: true,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: this.wantOnTop,
      webPreferences: {
        preload: path.resolve(this.host.preloadPath),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.on('moved', () => {
      // Windows may finish a native move after cancellation or a programmatic
      // reposition. A stale event must never recreate a cleared pin.
      if (this.getWindow() !== win || !this.pos || this.positioning || !win.isVisible()) return;
      const b = win.getBounds();
      if (this.pos.x === b.x && this.pos.y === b.y) return;
      this.pos = this.clampPos(b);
      this.remember(this.pos);
      this.refreshVisibility(true);
    });
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.yielding = false;
      }
    });
    this.win = win;
    loadAppWindow(win, this.host.rendererFile, this.host.devServerUrl, { floatingTimer: '1' });
    return win;
  }

  sync(pinned: Point | null | undefined, visible: boolean, onTop: boolean, theme: Manor['theme'] = defaultManor.theme): void {
    if (theme !== this.theme) {
      this.theme = theme;
      const wc = this.getWindow()?.webContents;
      if (wc && !wc.isDestroyed()) wc.send('luna:timer-theme', theme);
    }
    this.wantVisible = !!pinned && visible;
    this.wantOnTop = onTop;
    this.pos = pinned ? this.clampPos(pinned) : null;
    this.refreshVisibility(true);
  }

  refreshVisibility(reposition = false): void {
    const pos = this.pos;
    if (!pos || !this.wantVisible || this.yielding ||
        !this.host.canShow({ ...pos, width: FLOATING_TIMER_WIDTH, height: FLOATING_TIMER_HEIGHT })) {
      const win = this.getWindow();
      if (win?.isVisible()) win.hide();
      return;
    }
    const win = this.ensureWindow(pos);
    if (reposition || !win.isVisible()) {
      win.setAlwaysOnTop(this.wantOnTop, 'pop-up-menu');
      const b = win.getBounds();
      if (b.x !== pos.x || b.y !== pos.y) {
        this.positioning = true;
        try { win.setPosition(pos.x, pos.y, false); }
        finally { this.positioning = false; }
      }
    }
    if (!win.isVisible()) win.showInactive();
  }

  setYielding(yielding: boolean): void {
    if (this.yielding === yielding) return;
    this.yielding = yielding;
    this.refreshVisibility();
  }

  rescue(primary = false): void {
    if (!this.pos) return;
    const clamped = this.clampPos(this.pos, primary);
    if (clamped.x !== this.pos.x || clamped.y !== this.pos.y) {
      this.pos = clamped;
      this.remember(clamped);
    }
    this.refreshVisibility(true);
  }

  destroy(): void {
    this.pos = null;
    this.wantVisible = false;
    this.yielding = false;
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
  }
}
