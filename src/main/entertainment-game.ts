// SPDX-License-Identifier: MPL-2.0
import { normalizePrivateApps, normalizeQuietApps } from '../shared/quiet-apps';
import type { ForegroundSample } from './foreground-watcher';

// Only user-entered basenames go to the helper. Never request a title or
// return the observed filename. The optional display label stays in settings.
export type GamePlan = {
  readonly games: readonly string[];
  readonly exclude: readonly string[];
};

// Pass the enabled quiet rules, even when ordinary app scenes are disabled.
// Do not silently drop a broken exclusion, rule or game and grant an exception.
export function gamePlan(enabled: boolean, games: unknown, privateApps: unknown,
  quietRules: unknown): GamePlan | undefined {
  if (enabled !== true || !Array.isArray(privateApps) || !Array.isArray(quietRules)) return;
  const names = normalizePrivateApps(games);
  const exclude = normalizePrivateApps(privateApps);
  const rules = normalizeQuietApps(quietRules);
  if (!names?.length || !exclude || rules.length !== quietRules.length) return;
  const blocked = new Set([...exclude, ...rules.map(rule => rule.exe)].map(name => name.toUpperCase()));
  const allowed = names.filter(name => !blocked.has(name.toUpperCase()));
  if (allowed.length) return Object.freeze({ games: Object.freeze(allowed), exclude: Object.freeze(exclude) });
}

// Reference for a local foreground source. A native source performs this
// match on its side of the pipe, after checking the current window and rules.
// -2 is private or unverifiable, -1 is a known, unrelated foreground.
export function matchGame(plan: GamePlan, basename: unknown): number {
  if (typeof basename !== 'string' || basename !== basename.trim() || !normalizePrivateApps([basename])) return -2;
  const name = basename.toUpperCase();
  if (plan.exclude.some(item => item.toUpperCase() === name)) return -2;
  return plan.games.findIndex(item => item.length === basename.length && item.toUpperCase() === name);
}

export type GameSample = ForegroundSample & { gameIndex: number; self?: boolean };
const inactive = Object.freeze({ game: false, keepVisible: false });
const switchGrace = 4_000;
const maxGap = 5_000;

// Drive from the existing foreground probe. Two consecutive observations
// enter the scene. Only the current verified sample can waive fullscreen
// withdrawal, even while the pose survives a quick Alt+Tab or menu visit.
export class EntertainmentGame {
  private previous?: number;
  private candidate = -1;
  private lastGame = 0;
  private active = false;

  constructor(private plan?: GamePlan) {}

  // Revoke in-flight indices on a plan change, stop, lock or manual hide.
  reset(plan?: GamePlan) {
    this.plan = plan;
    this.previous = undefined;
    this.candidate = -1;
    this.active = false;
    return inactive;
  }

  sample(plan: GamePlan | undefined, sample: GameSample | undefined, now = Date.now()) {
    if (!plan) return this.reset();
    if (plan !== this.plan) return { game: this.active, keepVisible: false };
    if (!sample || sample.appMode !== null || !Number.isFinite(now) || now < 0 ||
        !Number.isInteger(sample.gameIndex) || sample.gameIndex < -1 || sample.gameIndex >= plan.games.length ||
        (sample.self !== undefined && typeof sample.self !== 'boolean') ||
        (sample.self && (sample.gameIndex !== -1 || sample.monitor !== null))) return this.reset(plan);
    const { gameIndex, monitor } = sample;
    if (monitor !== null && (!monitor || ![monitor.x, monitor.y, monitor.width, monitor.height]
      .every(value => Number.isInteger(value) && Math.abs(value) <= 1_000_000) ||
      monitor.width <= 0 || monitor.height <= 0)) return this.reset(plan);

    if (this.previous !== undefined && (now < this.previous || now - this.previous > maxGap)) this.reset(plan);
    if (gameIndex >= 0) {
      if (gameIndex === this.candidate && this.previous !== undefined && now > this.previous) this.active = true;
      this.lastGame = now;
    } else if (sample.self && this.active) {
      // A long drag or a menu is our interaction, not evidence of leaving
      // the game. It cannot start a session or grant a fullscreen waiver.
      this.lastGame = now;
    } else if (now - this.lastGame >= switchGrace || monitor !== null) {
      this.active = false;
    }
    this.candidate = gameIndex;
    this.previous = now;
    return { game: this.active, keepVisible: gameIndex >= 0 && monitor !== null };
  }
}
