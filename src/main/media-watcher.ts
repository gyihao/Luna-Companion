// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, MediaCue } from '../shared/types';
import { normalizePrivateApps, normalizeQuietApps } from '../shared/quiet-apps';
import type { EntertainmentPreferences, EntertainmentSignal } from '../shared/entertainment';
import { EntertainmentMedia, mediaPlan, type MediaPlan, type MediaSample } from './entertainment-media';
import { NativeProbe, windowsProbe } from './native-probe';
import type { LunaWatcher } from './watchers/bus';

const interval = 3_000;
const pauseBetweenSessions = 60_000;
const cooldown = 30 * 60_000;

type Watchers = LunaSettings['watchers'];
function allowPlayer(watchers: Watchers, exclude: string[], player: RegExp) {
  const quiet = watchers.appQuietEnabled ? watchers.quietApps : [];
  const rules = normalizeQuietApps(quiet);
  return Array.isArray(quiet) && quiet.length === rules.length &&
    ![...exclude, ...rules.map(rule => rule.exe)].some(exe => player.test(exe));
}

function decode(line: string, id: number, plan: MediaPlan, issuedAt: number): MediaSample | undefined {
  try {
    const data = JSON.parse(line);
    if (data?.id !== id || typeof data.playing !== 'boolean') return;
    const { playing, kind } = data;
    const fields = ['id', 'playing'];
    if (playing && (plan.music || plan.video)) {
      if (kind !== 'unknown' && kind !== 'music' && kind !== 'video') return;
      fields.push('kind');
      if (plan.metadata && kind !== 'unknown' && (kind === 'music' ? plan.music : plan.video)) {
        fields.push('title');
        if (kind === 'music') fields.push('artist');
      }
    }
    if (Object.keys(data).some(key => !fields.includes(key))) return;
    return { ...data, issuedAt };
  } catch { /* A broken stream is not a pause. */ }
}

// A session here is just a continuous stretch of playback. No player or
// media identifier is needed, even when the system changes current sessions.
export class MediaWatcher implements LunaWatcher {
  readonly id = 'media';
  private readonly probe = new NativeProbe<MediaSample>();
  private readonly scenes = new EntertainmentMedia();
  private started = false;
  private paused = false;
  private plan?: MediaPlan & { exclude: string[] };
  private unavailable = false;
  private lastSample?: number;
  private stoppedSince?: number;
  private phase: 'initial' | 'ready' | 'confirming' | 'consumed' = 'initial';
  private listening = false;
  private nextAllowed = 0;
  private seq = 0;

  constructor(
    private readonly preferences: () => Watchers,
    private readonly publish: (cue: MediaCue) => void,
    private readonly onUnavailable: (value: boolean) => void,
    private readonly open = windowsProbe('media-sense.exe'),
    private readonly entertainment?: () => EntertainmentPreferences,
    private readonly onScene?: (value: Pick<EntertainmentSignal, 'music' | 'video' | 'metadata'>) => void,
  ) {}

  start() {
    this.started = true;
    this.reconfigure();
  }

  stop() {
    this.started = false;
    this.reconfigure();
  }

  setPaused(value: boolean) {
    if (this.paused === value) return;
    this.paused = value;
    this.reconfigure();
  }

  reconfigure() {
    const enabled = this.started && !this.paused && !!this.open;
    const prefs = enabled ? this.entertainment?.() : undefined;
    const watchers = enabled ? this.preferences() : undefined;
    // The ordinary SMTC session may belong to any app, even with both
    // helpers disabled. A changed exclusion also retires any in-flight title.
    const exclude = normalizePrivateApps(watchers?.privateApps);
    const playback = watchers && exclude ? mediaPlan({
      legacy: watchers.mediaEnabled, music: prefs?.music.enabled,
      video: prefs?.video.enabled, metadata: prefs?.metadata,
      aimp: prefs?.aimpEnabled === true && allowPlayer(watchers, exclude, /^aimp(?:3|4|5|64)?\.exe$/i),
      bili: prefs?.biliEnabled === true && allowPlayer(watchers, exclude, /^(?:bilibili|哔哩哔哩)\.exe$/i),
    }) : undefined;
    const plan = playback && exclude ? { ...playback, exclude } : undefined;
    if (JSON.stringify(this.plan) === JSON.stringify(plan)) return;
    this.plan = plan;
    this.probe.stop();
    this.clearPlayback();
    if (!plan || !this.open) {
      this.setUnavailable(false);
      return;
    }
    let issuedAt = 0;
    this.probe.start({
      open: this.open,
      fields: () => {
        issuedAt = Date.now();
        const { music, video, metadata } = plan;
        const typed = music || video ? { music, video, metadata,
          ...(plan.aimp && { aimp: true }), ...(plan.bili && { bili: true }) } : {};
        return plan.exclude.length ? { ...typed, exclude: plan.exclude } : typed;
      },
      decode: (line, id) => decode(line, id, plan, issuedAt),
      failed: () => { this.setUnavailable(true); this.clearPlayback(); },
      sample: input => {
        this.setUnavailable(false);
        const now = Date.now();
        const { music, video, legacy } = this.scenes.sample(plan, input, now);
        const details = this.scenes.metadata(now);
        const delay = this.sample(legacy, now);
        this.onScene?.({ music, video, metadata: details ? { scene: music ? 'music' : 'video', ...details } : undefined });
        return delay;
      },
    });
  }

  private clearPlayback() {
    this.scenes.reset(this.plan);
    this.reset();
    this.onScene?.({ music: false, video: false });
  }

  private setUnavailable(value: boolean) {
    if (value === this.unavailable) return;
    this.unavailable = value;
    this.onUnavailable(value);
  }

  private cue(listen: boolean) {
    if (listen === this.listening) return;
    this.listening = listen;
    this.publish({ seq: ++this.seq, listen, issuedAt: Date.now() });
  }

  private reset() {
    this.phase = 'initial';
    this.stoppedSince = this.lastSample = undefined;
    this.cue(false);
  }

  private sample(playing: boolean, now: number) {
    if (this.lastSample !== undefined && (now < this.lastSample || now - this.lastSample > 3 * interval))
      this.reset();
    this.lastSample = now;
    if (!playing) {
      this.stoppedSince ??= now;
      if (this.phase !== 'consumed' || now - this.stoppedSince >= pauseBetweenSessions)
        this.phase = 'ready';
      this.cue(false);
      return interval;
    }
    this.stoppedSince = undefined;
    // Startup, resume and reconnect only establish the current state.
    if (this.phase === 'initial') this.phase = 'consumed';
    else if (this.phase === 'ready') this.phase = 'confirming';
    else if (this.phase === 'confirming') {
      this.phase = 'consumed';
      if (now >= this.nextAllowed) {
        // Consume even if the actor is busy. Never queue a delayed reaction.
        this.nextAllowed = now + cooldown;
        this.cue(true);
        return 1_000; // Check for an immediate pause during the gesture.
      }
    }
    return interval;
  }
}
