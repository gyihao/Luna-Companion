// SPDX-License-Identifier: MPL-2.0
import {
  normalizeFocusPreferences,
  type FocusAction, type FocusCue, type FocusSnapshot, type FocusUpdate,
} from '../shared/focus-timer';
import type { LunaStore, StoredFocusTimer } from './store';
import type { LunaWatcher } from './watchers/bus';

type State = StoredFocusTimer | { phase: 'idle' };
type Store = Pick<LunaStore, 'getSettings' | 'readFocusTimer' | 'saveFocusTimer'>;

const maxDuration = 180 * 60_000;
const cueWindow = 2_000;

function restore(value: unknown, now: number): State {
  if (!value || typeof value !== 'object') return { phase: 'idle' };
  const { phase, deadline, remainingMs } = value as Record<string, unknown>;
  if (phase === 'ready' || phase === 'finished') return { phase };
  if (phase === 'focus' || phase === 'rest') {
    if (remainingMs === undefined && typeof deadline === 'number' && Number.isSafeInteger(deadline)
        && deadline > 0 && deadline - now <= maxDuration) return { phase, deadline };
    if (deadline === undefined && typeof remainingMs === 'number' && Number.isSafeInteger(remainingMs)
        && remainingMs > 0 && remainingMs <= maxDuration) return { phase, remainingMs };
  }
  return { phase: 'idle' };
}

// The clock has no desktop, animation or provider dependencies. A live
// transition can suggest a cue, but the saved round never contains one.
export class FocusTimer implements LunaWatcher {
  readonly id = 'focus-timer';
  private started = false;
  private prefs = normalizeFocusPreferences();
  private state: State = { phase: 'idle' };
  private revision = 0;
  private observedAt = 0;
  private timer?: NodeJS.Timeout;
  private listening = false;

  constructor(
    private readonly store: Store,
    private readonly publish: (update: FocusUpdate) => void,
    private readonly power?: Pick<Electron.PowerMonitor, 'on' | 'off'>,
  ) {}

  get snapshot(): FocusSnapshot {
    const state = this.state;
    const deadline = 'deadline' in state ? state.deadline : null;
    return {
      revision: this.revision, enabled: this.prefs.focusEnabled, phase: state.phase,
      paused: 'remainingMs' in state, deadline,
      remainingMs: 'remainingMs' in state ? state.remainingMs : Math.max(0, (deadline ?? 0) - Date.now()),
    };
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.revision++;
    this.prefs = normalizeFocusPreferences(this.store.getSettings().watchers);
    this.state = { phase: 'idle' };
    if (!this.prefs.focusEnabled) return;
    const now = Date.now();
    let saved: unknown;
    try { saved = this.store.readFocusTimer(); } catch { return; }
    this.state = restore(saved, now);
    if ('deadline' in this.state && this.state.deadline <= now) {
      this.state = { phase: this.state.phase === 'focus' ? 'ready' : 'finished' };
      this.persist();
    } else if (saved != null && this.state.phase === 'idle') {
      this.persist();
    }
    this.schedule(now);
  }

  stop() {
    this.started = false;
    this.disarm();
  }

  reconfigure() {
    if (!this.started) return;
    const enabled = this.prefs.focusEnabled;
    this.prefs = normalizeFocusPreferences(this.store.getSettings().watchers);
    // Duration changes take effect the next time that stage starts.
    if (enabled !== this.prefs.focusEnabled) this.change({ phase: 'idle' });
  }

  command(action: FocusAction, revision: number): FocusSnapshot {
    if (!this.started || !this.prefs.focusEnabled || revision !== this.revision) return this.snapshot;
    const current = this.state;
    const now = Date.now();
    if ('deadline' in current && (now >= current.deadline || now < this.observedAt)) {
      // A click from an old menu must not act on the newly reached stage.
      this.reconcile();
      return this.snapshot;
    }
    const { phase } = current;
    if (action === 'start' && (phase === 'idle' || phase === 'finished')) {
      this.change({ phase: 'focus', deadline: now + this.prefs.focusMinutes * 60_000 }, 'start');
    } else if (action === 'rest' && phase === 'ready') {
      this.change({ phase: 'rest', deadline: now + this.prefs.restMinutes * 60_000 });
    } else if (action === 'pause' && 'deadline' in current) {
      this.change({ phase: current.phase, remainingMs: current.deadline - now });
    } else if (action === 'resume' && 'remainingMs' in current) {
      this.change({ phase: current.phase, deadline: now + current.remainingMs });
    } else if (action === 'stop' && phase !== 'idle' && phase !== 'finished') {
      this.change({ phase: 'idle' });
    }
    return this.snapshot;
  }

  // Explicit reconciliation on wake never replays an elapsed reminder.
  reconcile() {
    this.check(false);
  }

  // Keep the absolute deadline. A timeout queued across sleep must not
  // race the wake notification and deliver a just-expired cue.
  private suspend = () => clearTimeout(this.timer);
  private resume = () => this.reconcile();

  private disarm() {
    clearTimeout(this.timer);
    if (!this.listening) return;
    this.power?.off('suspend', this.suspend);
    this.power?.off('resume', this.resume);
    this.listening = false;
  }

  private check(live: boolean) {
    if (!this.started || !('deadline' in this.state)) return;
    const { deadline, phase } = this.state;
    const now = Date.now();
    if (now >= deadline) {
      const cue = phase === 'focus' ? 'focusEnd' : 'restEnd';
      const timely = live && now - deadline <= cueWindow;
      this.change({ phase: phase === 'focus' ? 'ready' : 'finished' },
        timely ? cue : undefined, timely ? deadline : now);
    } else if (now < this.observedAt) {
      // A clock correction cannot turn a short round into hours of waiting.
      this.change({ phase, deadline: now + (deadline - this.observedAt) });
    } else {
      this.schedule(now);
    }
  }

  private schedule(now: number) {
    if (!('deadline' in this.state)) return this.disarm();
    clearTimeout(this.timer);
    if (!this.listening && this.power) {
      this.power.on('suspend', this.suspend);
      this.power.on('resume', this.resume);
      this.listening = true;
    }
    this.observedAt = now;
    // One timeout, no per-second messages or writes. Recheck long stages
    // occasionally in case the user changes the system clock.
    const delay = Math.min(this.state.deadline - now, 60_000);
    this.timer = setTimeout(() => this.check(true), delay);
  }

  private change(next: State, cue?: FocusCue, issuedAt = Date.now()) {
    this.state = next;
    this.revision++;
    this.schedule(Date.now());
    this.persist();
    this.publish({ snapshot: this.snapshot, issuedAt, ...(cue ? { cue } : {}) });
  }

  private persist() {
    try {
      this.store.saveFocusTimer(this.state.phase === 'idle' ? null : this.state);
    } catch {
      // Keep timing in memory. Prefer no resume to resuming a stale stage.
      try { this.store.saveFocusTimer(null); } catch { /* Storage unavailable. */ }
    }
  }
}
