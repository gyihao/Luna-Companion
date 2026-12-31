// SPDX-License-Identifier: MPL-2.0
import type { BrowserWindow, Point, Rectangle } from 'electron';
import { inTimeWindow, parseTimeMinutes } from '../shared/time-window';
import type { QuietChange, QuietSnapshot, ReturnKind } from '../shared/types';
import type { AwayState } from './away-watcher';
import type { ForegroundWatcher } from './foreground-watcher';
import { PANEL_KINDS, type PanelManager } from './panels';

type Window = Pick<BrowserWindow, 'isDestroyed' | 'isVisible' | 'getBounds' | 'hide' | 'showInactive'>;

export interface QuietSources {
  system: () => QuietSnapshot;
  quietSchedule?: () => { enabled: boolean; start: string; end: string };
  foreground: Pick<ForegroundWatcher, 'quietEnabled' | 'snapshot'>;
  pet: () => Window | null;
  petArea?: (bounds: Rectangle) => Rectangle;
  panels: () => Pick<PanelManager, 'getVisibility' | 'getWindow'> | null;
  physicalPoint: (point: Point) => Point;
  setAwayPaused: (paused: boolean) => void;
  setCompanionshipPaused: (paused: boolean) => void;
  setGamePaused?: (paused: boolean) => void;
  publish: (state: QuietChange) => void;
  syncTimer?: () => void;
}

// Window visibility is separate from the user's intent. Keep panels logically
// open while withdrawn, including any draft, and restore only our own hides.
export class QuietWindows {
  private active = false;
  private requested = true;
  private wake?: ReturnType<typeof setTimeout>;
  private scheduleTimer?: ReturnType<typeof setInterval>;
  private showPending = true;
  private awayPaused = true;
  private readonly withdrawn = new WeakSet<Window>();
  private state: QuietSnapshot = { revision: 0, manual: false, locked: false, suspended: false };

  constructor(private readonly sources: QuietSources) {}

  get snapshot() { return this.state; }
  get wantsPet() { return this.requested; }

  private covers(bounds: Rectangle | undefined, manual: boolean) {
    const sample = this.sources.foreground.snapshot;
    if (sample?.appMode === 'hide') return true;
    if (sample?.keepVisible && !sample.appMode && !manual && this.requested) return false;
    const area = sample?.monitor;
    if (!area || !bounds) return false;
    const { x, y } = this.sources.physicalPoint({
      x: Math.floor(bounds.x + bounds.width / 2),
      y: Math.floor(bounds.y + bounds.height / 2),
    });
    return x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
  }

  // A pinned timer can be on a different monitor from the pet. Its location
  // is known even before a native window has been created.
  canShowTimer(bounds: Rectangle): boolean {
    const { manual, locked, suspended, away } = this.state;
    const { quietEnabled, snapshot } = this.sources.foreground;
    return this.active && this.requested && !manual && !locked && !suspended && !away &&
      (!quietEnabled || !!snapshot) && !snapshot?.appMode && !this.covers(bounds, manual);
  }

  start() {
    this.active = true;
    if (this.sources.quietSchedule && !this.scheduleTimer) {
      this.scheduleTimer = setInterval(() => this.refresh(), 30_000);
    }
    this.refresh();
  }

  stop() {
    this.cancelWake();
    if (this.scheduleTimer) {
      clearInterval(this.scheduleTimer);
      this.scheduleTimer = undefined;
    }
    this.active = false;
    this.sources.syncTimer?.();
    this.sources.setGamePaused?.(true);
    this.sources.setCompanionshipPaused(true);
  }

  syncCompanionship() {
    const pet = this.sources.pet();
    const { manual, locked, suspended, away } = this.state;
    // While absent, a confirmed fullscreen exception is still a visibility
    // decision. Dropping it would hide Luna, clear absence and start a loop.
    // The scene and media signals are always paused below.
    this.sources.setGamePaused?.(!this.active || !this.requested || !pet || pet.isDestroyed() ||
      manual || locked || suspended || (!!away && !this.sources.foreground.snapshot?.keepVisible));
    this.sources.setCompanionshipPaused(!this.active || this.awayPaused || !!this.state.away ||
      !pet || pet.isDestroyed() || !pet.isVisible());
  }

  setAway({ away, returned }: AwayState) {
    if (!this.active || this.awayPaused || !!this.state.away === away) return;
    const pet = this.sources.pet();
    const visible = pet && !pet.isDestroyed() && pet.isVisible();
    this.update({ ...this.state, away }, !away && visible ? returned : undefined);
    this.sources.syncTimer?.();
    this.syncCompanionship();
  }

  get hiddenForHour() { return !!this.wake; }

  private cancelWake() {
    clearTimeout(this.wake);
    this.wake = undefined;
  }

  hideForHour(refreshTray: () => void) {
    this.setPetVisible(false);
    this.wake = setTimeout(() => {
      // Restore user intent through the same lock/fullscreen policy as the tray.
      this.setPetVisible(true);
      refreshTray();
    }, 3_600_000);
    refreshTray();
  }

  setPetVisible(visible: boolean) {
    this.cancelWake();
    this.requested = this.showPending = visible;
    const pet = this.sources.pet();
    if (!visible && pet && !pet.isDestroyed()) {
      this.withdrawn.delete(pet);
      if (pet.isVisible()) pet.hide();
    }
    this.refresh();
  }

  refresh() {
    if (!this.active) return;
    const sched = this.sources.quietSchedule?.();
    let scheduledQuiet = false;
    if (sched?.enabled) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const startMin = parseTimeMinutes(sched.start, 60);
      const endMin = parseTimeMinutes(sched.end, 7 * 60);
      scheduledQuiet = inTimeWindow(nowMin, startMin, endMin);
    }
    const sys = this.sources.system();
    const manual = sys.manual || scheduledQuiet;
    const { locked, suspended } = sys;
    const { quietEnabled, snapshot: sample } = this.sources.foreground;
    const blocked = locked || suspended;
    // The watcher always settles the initial probe (including on timeout).
    // Don't briefly show windows over a game at startup or on unlock.
    if (!blocked && quietEnabled && !sample) {
      // The renderer may ask for its initial state before the first reply.
      // Honour manual quiet immediately but keep a prior lock until settled.
      this.applyDesktop({ ...this.state, manual }, true);
      this.sources.syncTimer?.();
      this.syncCompanionship();
      return;
    }

    const pet = this.sources.pet();
    const bounds = pet && !pet.isDestroyed() ? pet.getBounds() : undefined;
    const actor = bounds && this.sources.petArea ? this.sources.petArea(bounds) : bounds;
    const foreground = blocked ? undefined :
      this.covers(actor, manual) ? 'hide' : sample?.appMode ?? undefined;
    this.applyDesktop({ manual, locked, suspended, foreground },
      blocked || manual || !!foreground || !this.requested || !pet || pet.isDestroyed());
    // The covered monitor can change without changing the pet's snapshot.
    this.sources.syncTimer?.();
    if (!blocked && pet && !pet.isDestroyed() && this.requested) {
      this.reconcile(pet, foreground === 'hide', this.showPending);
      this.showPending = false;
    }
    this.syncCompanionship();
    if (blocked) return;
    const panels = this.sources.panels();
    if (!panels) return;
    const open = panels.getVisibility();
    for (const kind of PANEL_KINDS) {
      const panel = panels.getWindow(kind);
      if (!panel || panel.isDestroyed()) continue;
      if (open[kind]) this.reconcile(panel, this.covers(panel.getBounds(), manual), false);
      else this.withdrawn.delete(panel);
    }
  }

  private applyDesktop(base: Omit<QuietSnapshot, 'revision'>, paused: boolean) {
    // Drop the old absence in the same revision as a higher-priority reason.
    // Pausing the sampler may synchronously clear it too.
    this.awayPaused = paused;
    this.update({ ...base, away: !paused && this.state.away });
    this.sources.setAwayPaused(paused);
  }

  private update({ manual, locked, suspended, foreground, away }: Omit<QuietSnapshot, 'revision'>, returned?: ReturnKind) {
    const previous = this.state;
    if (manual === previous.manual && locked === previous.locked &&
        suspended === previous.suspended && foreground === previous.foreground && !!away === !!previous.away) return;
    this.state = { revision: previous.revision + 1, manual, locked, suspended, foreground, ...(away && { away }) };
    this.sources.publish(returned ? { ...this.state, returned } : this.state);
  }

  private reconcile(win: Window, hide: boolean, show: boolean) {
    const visible = win.isVisible();
    if (hide) {
      if (visible || show) this.withdrawn.add(win);
      if (visible) win.hide();
    } else if ((this.withdrawn.delete(win) || show) && !visible) {
      win.showInactive();
    }
  }
}
