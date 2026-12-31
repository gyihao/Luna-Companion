// SPDX-License-Identifier: MPL-2.0
import type { Rectangle } from 'electron';

export interface YieldWindowHandle {
  id: string;
  isAlive(): boolean;
  isVisible(): boolean;
  getBounds(): Rectangle;
  wantsAlwaysOnTop(): boolean;
  topmostLevel(): 'screen-saver' | 'floating' | 'pop-up-menu';
  setAlwaysOnTop(flag: boolean, level?: 'screen-saver' | 'floating' | 'pop-up-menu'): void;
  setOpacity(opacity: number): void;
  setClickThroughYield(yielding: boolean): void;
}

export interface TrayOverlapRect extends Rectangle {
  kind: 'own-menu' | 'tray-overflow' | 'tray-notify' | 'tray-menu';
}

export function rectsOverlap(a: Rectangle, b: Rectangle): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Targeted tray yield controller:
 * - The production tray only notifies us about Luna's own menu. The optional
 *   rectangle input does not observe other applications or the system tray.
 * - Never affects the whole taskbar, ordinary app menus, or other windows' z-order.
 */
export class TrayYieldController {
  private windows = new Map<string, YieldWindowHandle>();
  private yielded = new Set<string>();
  private ownMenuOpen = false;
  private externalRects: TrayOverlapRect[] = [];
  private ownMenuTimer?: ReturnType<typeof setTimeout>;

  register(handle: YieldWindowHandle): void {
    this.windows.set(handle.id, handle);
    this.reconcile();
  }

  unregister(id: string): void {
    this.restoreOne(id);
    this.windows.delete(id);
  }

  setOwnMenuOpen(open: boolean, safetyTimeoutMs = 15_000): void {
    if (this.ownMenuTimer) {
      clearTimeout(this.ownMenuTimer);
      this.ownMenuTimer = undefined;
    }
    this.ownMenuOpen = open;
    if (open && safetyTimeoutMs > 0) {
      this.ownMenuTimer = setTimeout(() => {
        this.ownMenuOpen = false;
        this.ownMenuTimer = undefined;
        this.reconcile();
      }, safetyTimeoutMs);
    }
    this.reconcile();
  }

  setExternalOverlaps(rects: TrayOverlapRect[]): void {
    this.externalRects = rects;
    this.reconcile();
  }

  isYielding(id: string): boolean {
    return this.yielded.has(id);
  }

  restoreAll(): void {
    if (this.ownMenuTimer) {
      clearTimeout(this.ownMenuTimer);
      this.ownMenuTimer = undefined;
    }
    this.ownMenuOpen = false;
    this.externalRects = [];
    for (const id of Array.from(this.yielded)) this.restoreOne(id);
  }

  private reconcile(): void {
    for (const [id, win] of this.windows) {
      if (!win.isAlive()) {
        this.yielded.delete(id);
        continue;
      }
      // The timer yields by hiding itself. Keep the matching restore even
      // across duplicate menu-will-show events and the safety timeout.
      if (!this.yielded.has(id) && !win.isVisible()) continue;
      const bounds = win.getBounds();
      const shouldYield = this.ownMenuOpen || this.externalRects.some((r) => rectsOverlap(bounds, r));
      if (shouldYield && !this.yielded.has(id)) {
        this.yielded.add(id);
        win.setClickThroughYield(true);
        if (win.wantsAlwaysOnTop()) win.setAlwaysOnTop(false);
        win.setOpacity(0.18);
      } else if (!shouldYield && this.yielded.has(id)) {
        this.restoreOne(id);
      }
    }
  }

  private restoreOne(id: string): void {
    if (!this.yielded.delete(id)) return;
    const win = this.windows.get(id);
    if (!win || !win.isAlive()) return;
    win.setOpacity(1);
    if (win.wantsAlwaysOnTop()) win.setAlwaysOnTop(true, win.topmostLevel());
    win.setClickThroughYield(false);
  }
}
