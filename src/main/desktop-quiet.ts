// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, QuietSnapshot } from '../shared/types';
import type { LunaWatcher } from './watchers/bus';

type Preferences = Pick<LunaSettings['watchers'], 'quietMode' | 'lockQuietEnabled'>;
type PowerSource = Pick<Electron.PowerMonitor, 'on' | 'off' | 'getSystemIdleState'>;

// These are state changes, never notifications or work results. Only the pet
// needs the snapshot. In particular, don't add lock events to recent activity.
export class DesktopQuietWatcher implements LunaWatcher {
  readonly id = 'desktop-quiet';
  private state: QuietSnapshot = { revision: 0, manual: false, locked: false, suspended: false };
  private started = false;
  private listening = false;
  private resuming = false;
  private retry?: NodeJS.Timeout;

  constructor(
    private readonly power: PowerSource,
    private readonly preferences: () => Preferences,
    private readonly publish: (next: QuietSnapshot) => void,
  ) {}

  get snapshot() { return this.state; }

  start(): void {
    this.started = true;
    this.reconfigure();
  }

  stop(): void {
    this.started = false;
    this.disconnect();
  }

  reconfigure(): void {
    if (!this.started) return;
    const { quietMode, lockQuietEnabled } = this.preferences();
    const manual = quietMode === true;
    if (lockQuietEnabled === false) {
      this.disconnect();
      this.update(manual, false, false);
    } else if (!this.listening) {
      this.listening = true;
      this.power.on('lock-screen', this.lock);
      this.power.on('unlock-screen', this.unlock);
      this.power.on('suspend', this.suspend);
      this.power.on('resume', this.resume);
      this.update(manual, this.readLock() === true, false);
    } else {
      this.update(manual, this.state.locked, this.state.suspended);
    }
  }

  private disconnect() {
    this.cancelResume();
    if (!this.listening) return;
    this.listening = false;
    this.power.off('lock-screen', this.lock);
    this.power.off('unlock-screen', this.unlock);
    this.power.off('suspend', this.suspend);
    this.power.off('resume', this.resume);
  }

  private update(manual: boolean, locked: boolean, suspended: boolean) {
    const previous = this.state;
    if (previous.manual === manual && previous.locked === locked && previous.suspended === suspended) return;
    this.state = { revision: previous.revision + 1, manual, locked, suspended };
    this.publish(this.state);
  }

  // Retain only whether the screen is locked. No idle duration or polling.
  private readLock(): boolean | undefined {
    try {
      const status = this.power.getSystemIdleState(1);
      if (status === 'locked') return true;
      if (status === 'active' || status === 'idle') return false;
    } catch { /* The session can be unavailable during a power transition. */ }
    return undefined;
  }

  private cancelResume() {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.resuming = false;
  }

  private lock = () => this.screenChanged(true);
  private unlock = () => this.screenChanged(false);

  private screenChanged(locked: boolean) {
    const suspended = this.state.suspended && !this.resuming;
    this.cancelResume();
    this.update(this.state.manual, locked, suspended);
  }

  private suspend = () => {
    this.cancelResume();
    this.update(this.state.manual, this.state.locked, true);
  };

  private resume = () => {
    if (this.resuming) return;
    this.resuming = true;
    this.checkResume(0);
  };

  // A wake can precede the lock event. Keep quiet until a screen event or
  // a settled check confirms the new session, even if an unlock was missed.
  private checkResume(attempt: number) {
    const locked = this.readLock();
    if (locked === true || (locked === false && attempt > 0) ||
        (!this.state.suspended && !this.state.locked)) {
      this.cancelResume();
      this.update(this.state.manual, locked === true, false);
      return;
    }
    // Unknown is not an unlock. Limit retries, then wait for an explicit
    // screen event or for automatic quiet to be switched off.
    if (attempt < 2) {
      this.retry = setTimeout(() => this.checkResume(attempt + 1), attempt ? 1500 : 400);
    }
  }
}
