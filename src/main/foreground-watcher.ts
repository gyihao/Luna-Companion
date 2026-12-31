// SPDX-License-Identifier: MPL-2.0
import { NativeProbe, windowsProbe } from './native-probe';
import { normalizePrivateApps, normalizeQuietApps } from '../shared/quiet-apps';
import { APP_SCENES, type AppScene, type LunaSettings, type QuietAppRule, type SceneCue } from '../shared/types';
import { ForegroundScenes } from './foreground-scenes';
import { EntertainmentGame, gamePlan, type GamePlan } from './entertainment-game';
import type { EntertainmentPreferences } from '../shared/entertainment';
import type { LunaWatcher } from './watchers/bus';

type Monitor = { x: number; y: number; width: number; height: number };
export type ForegroundSample = { monitor: Monitor | null; appMode: QuietAppRule['mode'] | null; keepVisible?: true };
type Context = { titles: boolean; exclude: string[] };
type Plan = { screen: boolean; rules: QuietAppRule[]; context?: Context; game?: GamePlan };
type Reading = { quiet: ForegroundSample; scene?: AppScene; gameIndex: number; self?: boolean };
const clear: ForegroundSample = { monitor: null, appMode: null };
const interval = 800;

function equal(a: ForegroundSample | undefined, b: ForegroundSample) {
  return a?.appMode === b.appMode && a.keepVisible === b.keepVisible &&
    a.monitor?.x === b.monitor?.x && a.monitor?.y === b.monitor?.y &&
    a.monitor?.width === b.monitor?.width && a.monitor?.height === b.monitor?.height;
}

// No process names or window contents survive the boundary. The numeric
// rule index is meaningful only for the immutable plan used by this child.
function decode(line: string, id: number, plan: Plan): Reading | undefined {
  try {
    const data = JSON.parse(line);
    if (data?.id !== id || !Number.isInteger(data.app) || data.app < -1 || data.app >= plan.rules.length) return;
    const appMode = plan.rules[data.app]?.mode ?? null;
    const gameIndex = plan.game && !appMode && Number.isInteger(data.gameIndex) &&
      data.gameIndex >= -1 && data.gameIndex < plan.game.games.length ? data.gameIndex : -2;
    const self = data.self;
    if (data.monitor === null) {
      const scene = !appMode && (!plan.game || gameIndex === -1) && !self && plan.context &&
        APP_SCENES.includes(data.scene) ? data.scene : undefined;
      return { quiet: { appMode, monitor: null }, scene, gameIndex, self };
    }
    if (!plan.screen) return;
    const { x, y, width, height } = data.monitor;
    if (![x, y, width, height].every(n => Number.isInteger(n) && Math.abs(n) <= 1_000_000) ||
        width <= 0 || height <= 0) return;
    return { quiet: { appMode, monitor: { x, y, width, height } }, gameIndex, self };
  } catch { return; }
}

export class ForegroundWatcher implements LunaWatcher {
  readonly id = 'foreground';
  private started = false;
  private paused = false;
  private plan?: Plan;
  private current?: ForegroundSample;
  private candidate?: ForegroundSample;
  private readonly probe = new NativeProbe<Reading>();
  private readonly scenes: ForegroundScenes;
  private scenePaused = false;
  private sceneGeneration = 0;
  private readonly game = new EntertainmentGame();
  private gamePaused = false;
  private gameLabels: string[] = [];
  private activeGame = -1;
  private unavailable = false;

  constructor(
    private readonly preferences: () => LunaSettings['watchers'],
    private readonly publish: (sample: ForegroundSample) => void,
    private readonly onUnavailable: (value: boolean) => void = () => {},
    onScene: (cue: SceneCue) => void = () => {},
    private readonly open = windowsProbe('desktop-sense.exe'),
    private readonly entertainment?: () => EntertainmentPreferences,
    private readonly onGame?: (active: boolean, name?: string) => void,
  ) { this.scenes = new ForegroundScenes(onScene); }

  get enabled() { return !!this.plan; }
  // Scene sampling alone must never gate the initial display of the pet.
  get quietEnabled() { return !!(this.plan?.screen || this.plan?.rules.length); }
  get snapshot() { return this.current; }

  start() {
    this.started = true;
    this.reconfigure();
  }

  stop() {
    this.started = false;
    this.probe.stop();
    this.resetGame();
    this.scenes.reset();
    this.plan = this.current = this.candidate = undefined;
    this.unavailable = false;
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    this.reconfigure();
  }

  setScenePaused(paused: boolean) {
    if (this.scenePaused === paused) return;
    this.scenePaused = paused;
    if (paused) this.onGame?.(false);
    this.sceneGeneration++;
    this.scenes.reset();
    // Keep resolving quiet rules, but strip context from subsequent probes.
    // With neither quiet rule enabled the whole process can exit.
    if (!this.quietEnabled) this.reconfigure();
  }

  // Fullscreen withdrawal itself must not stop matching designated games.
  // Otherwise a switch from another fullscreen app could never restore Luna.
  setGamePaused(value: boolean) {
    if (value === this.gamePaused) return;
    this.gamePaused = value;
    this.reconfigure();
  }

  private resetGame(plan?: GamePlan) {
    this.game.reset(plan);
    this.activeGame = -1;
    this.onGame?.(false);
  }

  reconfigure() {
    if (!this.started) return;
    const settings = !this.paused && this.open ? this.preferences() : undefined;
    const screen = !!settings && settings.fullscreenQuietEnabled !== false;
    const rules = settings?.appQuietEnabled === true ? normalizeQuietApps(settings.quietApps) : [];
    const exclude = settings?.foregroundEnabled === true ? normalizePrivateApps(settings.privateApps) : undefined;
    const context = exclude && settings ? { titles: settings.windowTitleEnabled === true, exclude } : undefined;
    const prefs = settings && !this.gamePaused && !settings.quietMode ? this.entertainment?.() : undefined;
    const game = prefs && settings && Array.isArray(prefs.games) ?
      gamePlan(prefs.game?.enabled, prefs.games.map(entry => entry?.exe), settings.privateApps,
        settings.appQuietEnabled ? settings.quietApps : []) : undefined;
    // Labels never enter the helper. Avoid cloning all preferences on every poll.
    this.gameLabels = game?.games.map(exe => prefs?.games.find(item => item.exe === exe)?.name ?? '') ?? [];
    const needed = screen || rules.length > 0 || (!!context && !this.scenePaused) || !!game;
    const prior = this.plan;
    if (!needed && !prior) return;
    const sameRules = !!prior && prior.rules.length === rules.length &&
      rules.every((rule, i) => rule.exe === prior.rules[i]!.exe && rule.mode === prior.rules[i]!.mode);
    if (needed && sameRules && screen === prior.screen &&
        JSON.stringify(context) === JSON.stringify(prior.context) &&
        JSON.stringify(game) === JSON.stringify(prior.game)) {
      if (this.activeGame >= 0 && !this.scenePaused) this.onGame?.(true, this.gameLabels[this.activeGame]);
      return;
    }
    this.probe.stop();
    this.scenes.reset();
    this.candidate = undefined;
    const plan = this.plan = needed ? { screen, rules, context, game } : undefined;
    this.resetGame(game);
    if (this.current) {
      // A disabled detector gives up its result immediately. Keep the other
      // detector's stable result, so changing a rule can't flash a full-screen pet.
      this.report({ monitor: screen ? this.current.monitor : null, appMode: sameRules ? this.current.appMode : null });
    }
    if (plan !== this.plan) return;
    if (plan) this.connect(plan);
    else {
      this.current = undefined;
      this.setUnavailable(false);
    }
  }

  private setUnavailable(value: boolean) {
    if (this.unavailable === value) return;
    this.unavailable = value;
    this.onUnavailable(value);
  }

  private report(sample: ForegroundSample) {
    if (equal(this.current, sample)) return;
    this.current = sample;
    this.publish(sample);
  }

  private connect(plan: Plan) {
    if (plan !== this.plan || !this.open) return;
    const base = { pid: process.pid, screen: plan.screen, apps: plan.rules.map(rule => rule.exe), game: plan.game };
    let generation: number | undefined;
    let issuedAt = 0;
    this.probe.start({
      open: this.open,
      fields: () => {
        issuedAt = Date.now();
        generation = !this.scenePaused && plan.context ? this.sceneGeneration : undefined;
        return generation === undefined ? base : { ...base, context: plan.context };
      },
      decode: (line, id) => decode(line, id, plan),
      failed: () => {
        this.scenes.reset();
        this.resetGame(plan.game);
        this.candidate = undefined;
        this.setUnavailable(true);
        this.report(this.current?.keepVisible ? { monitor: this.current.monitor, appMode: null } : clear);
      },
      sample: ({ quiet: sample, scene, gameIndex, self }, replies) => {
        this.setUnavailable(false);
        const now = Date.now();
        const valid = now >= issuedAt && now - issuedAt <= 4_000;
        const { game, keepVisible } = this.game.sample(plan.game, valid ? { ...sample, gameIndex, self } : undefined, now);
        if (keepVisible) sample.keepVisible = true;
        // Confirm changes twice. Probe sooner on entry and wait longer to restore.
        if (equal(this.current, sample) || equal(this.candidate, sample) || (!this.current && equal(sample, clear)) ||
            (this.current?.keepVisible && !keepVisible && sample.monitor)) {
          this.candidate = undefined;
          this.report(sample);
        } else {
          this.candidate = sample;
          // Don't keep startup or unlock waiting indefinitely during rapid switching.
          if (!this.current && replies >= 4) this.report(clear);
        }
        if (plan === this.plan) {
          if (plan.game) {
            if (!game) this.activeGame = -1;
            else if (gameIndex >= 0) this.activeGame = gameIndex;
            this.onGame?.(game && !this.scenePaused, this.gameLabels[this.activeGame]);
          }
          if (generation === this.sceneGeneration && !this.scenePaused) this.scenes.sample(game ? undefined : scene);
        }
        if (!this.quietEnabled) return 1600;
        return this.candidate && !equal(sample, clear) ? 200 : interval;
      },
    });
  }
}
