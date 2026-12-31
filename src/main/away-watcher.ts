// SPDX-License-Identifier: MPL-2.0
import { normalizeAwayMinutes, type LunaSettings, type ReturnKind } from '../shared/types';
import type { LunaWatcher } from './watchers/bus';

type Preferences = Pick<LunaSettings['watchers'], 'awayEnabled' | 'awayMinutes'>;
export type AwayState = { away: boolean; returned?: ReturnKind };

const normalPoll = 10_000;
const awayPoll = 2_000;
const longSeconds = 30 * 60;
const welcomeCooldown = 30 * 60_000;

// Only the system's idle counter is read. Keep neither the raw value nor a
// history of activity. A return is a one-shot hint, never a durable state.
export class AwayWatcher implements LunaWatcher {
  readonly id = 'away';
  private started = false;
  private paused = false;
  private threshold = 0;
  private timer?: NodeJS.Timeout;
  private lastPoll?: number;
  private armed = false;
  private absence?: ReturnKind;
  private welcomeAfter = 0;

  constructor(
    private readonly power: Pick<Electron.PowerMonitor, 'getSystemIdleTime'>,
    private readonly preferences: () => Preferences,
    private readonly publish: (state: AwayState) => void,
  ) {}

  start() {
    this.started = true;
    this.reconfigure();
  }

  stop() {
    this.started = false;
    this.reconfigure();
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    this.reconfigure();
  }

  reconfigure() {
    const options = this.started && !this.paused ? this.preferences() : undefined;
    const threshold = options?.awayEnabled === true ? normalizeAwayMinutes(options.awayMinutes) * 60 : 0;
    if (this.threshold === threshold) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.threshold = threshold;
    this.lastPoll = undefined;
    this.armed = false;
    if (this.absence) {
      this.absence = undefined;
      this.publish({ away: false });
    }
    if (this.threshold && !this.timer) this.poll();
  }

  private readIdle(): number | undefined {
    try {
      const idle = this.power.getSystemIdleTime();
      if (Number.isSafeInteger(idle) && idle >= 0) return idle;
    } catch { /* The session may have disappeared during a power transition. */ }
    return undefined;
  }

  private poll = () => {
    const now = Date.now();
    const idle = this.readIdle();
    const previous = this.absence;
    let returned: ReturnKind | undefined;

    // A sleep, a clock jump or a failed read breaks continuity. Don't turn
    // activity from before startup, resume or reconfiguration into a welcome.
    if (idle === undefined || this.lastPoll === undefined ||
        now < this.lastPoll || now - this.lastPoll > 3 * (previous ? awayPoll : normalPoll)) {
      this.absence = undefined;
      this.armed = false;
    }
    this.lastPoll = now;
    if (idle !== undefined) {
      if (!this.armed) {
        this.armed = idle <= normalPoll / 1000 + 1;
      } else if (idle >= this.threshold) {
        this.absence = idle >= longSeconds ? 'long' : 'short';
      } else {
        // A late sample can end an absence but must not greet stale input.
        if (this.absence && idle <= 5 && now >= this.welcomeAfter) {
          returned = this.absence;
          this.welcomeAfter = now + welcomeCooldown;
        }
        this.absence = undefined;
      }
    }

    const delay = idle === undefined ? 60_000 : this.absence ? awayPoll : normalPoll;
    this.timer = setTimeout(this.poll, delay);
    if (!!previous !== !!this.absence)
      this.publish(returned ? { away: false, returned } : { away: !!this.absence });
  };
}
