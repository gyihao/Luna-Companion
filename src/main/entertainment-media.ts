// SPDX-License-Identifier: MPL-2.0
export type MediaPlan = Readonly<{ music: boolean; video: boolean; legacy: boolean; metadata: boolean; aimp?: boolean; bili?: boolean }>;

// One automatic probe for both scene switches and the old silent response.
// A manual choice is local to the actor and never starts a probe.
export function mediaPlan(options: Partial<MediaPlan>): MediaPlan | undefined {
  const music = options.music === true;
  const video = options.video === true;
  const legacy = options.legacy === true;
  if (music || video || legacy)
    return Object.freeze({ music, video, legacy, metadata: (music || video) && options.metadata === true,
      aimp: music && options.aimp === true, bili: video && options.bili === true });
}

export type MediaSample = {
  id: number;
  issuedAt: number; // local time of the request, not a timestamp from the player
  playing: boolean;
  kind?: 'music' | 'video' | 'unknown';
  title?: string;
  artist?: string;
};

// Only these flags travel to the scene and the existing 2A-4 clock.
type MediaState = Readonly<{ music: boolean; video: boolean; legacy: boolean }>;
type Details = Readonly<{ title?: string; artist?: string }>;
const silent = Object.freeze({ music: false, video: false, legacy: false });
const signals = {
  music: Object.freeze({ ...silent, music: true }),
  video: Object.freeze({ ...silent, video: true }),
  legacy: Object.freeze({ ...silent, legacy: true }),
};

const replyTimeout = 4_000; // same as NativeProbe
const sampleGap = 9_000; // three normal polls
const separatePlayback = 60_000;

function label(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 128 ||
      /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)) return;
  return value.trim() || undefined;
}

// Each accepted sample replaces the entire current observation. No history,
// callbacks or background timers. A probe failure or opt-out must call reset.
export class EntertainmentMedia {
  private lastId = 0;
  private previous?: number;
  private stopped?: number;
  private claimed = false;
  private state: MediaState = silent;
  private details?: Details;

  constructor(private plan?: MediaPlan) {}

  reset(plan?: MediaPlan) {
    if (this.plan !== plan) this.lastId = 0;
    this.plan = plan;
    this.previous = this.stopped = undefined;
    this.details = undefined;
    this.claimed = false;
    return this.state = silent;
  }

  current(now = Date.now()): MediaState {
    if (!Number.isFinite(now) || now < 0 ||
        (this.previous !== undefined && (now < this.previous || now - this.previous > sampleGap)))
      this.reset(this.plan);
    return this.state;
  }

  metadata(now = Date.now()) {
    this.current(now);
    return this.details;
  }

  sample(plan: MediaPlan | undefined, input: MediaSample | undefined, now = Date.now()): MediaState {
    if (!plan) return this.reset();
    this.current(now);
    if (plan !== this.plan) return this.state;
    if (!input || !Number.isSafeInteger(input.id) || input.id < 1) return this.reset(plan);
    if (input.id <= this.lastId) return this.state;
    this.lastId = input.id;
    const { playing, issuedAt, kind } = input;
    if (!Number.isFinite(now) || !Number.isFinite(issuedAt) || issuedAt < 0 || now < issuedAt ||
        now - issuedAt > replyTimeout || typeof playing !== 'boolean' ||
        (kind !== undefined && kind !== 'music' && kind !== 'video' && kind !== 'unknown'))
      return this.reset(plan);

    this.previous = now;
    this.details = undefined;
    if (!playing) {
      this.stopped ??= now;
      if (now - this.stopped >= separatePlayback) this.claimed = false;
      return this.state = silent;
    }
    this.stopped = undefined;
    if ((!plan.music && !plan.video) || !kind || kind === 'unknown') {
      // A missing type during a track change must not start another 08.
      return this.state = plan.legacy && !this.claimed ? signals.legacy : silent;
    }
    this.claimed = true;
    if (!plan[kind]) return this.state = silent;
    if (plan.metadata) {
      const title = label(input.title);
      const artist = kind === 'music' ? label(input.artist) : undefined;
      if (title || artist) this.details = Object.freeze({ title, artist });
    }
    return this.state = signals[kind];
  }
}
