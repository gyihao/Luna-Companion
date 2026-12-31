// SPDX-License-Identifier: MPL-2.0
import type { RemarkPreferences } from '../shared/remarks';
import { workEventLimits } from '../shared/work-triggers';

const hour = 3_600_000;

// The generator has its own timeout. The reading clock starts only once
// we can actually display a line, including an offline fallback.
export async function resolveBubble(
  request: Promise<string | null>, fallback: string, stillCurrent: () => boolean,
  commit: (line: string, generated: boolean) => void,
) {
  const reply = await request.catch(() => null);
  if (stillCurrent()) commit(reply || fallback, !!reply);
}

// A single allowance follows the user between work, the desktop and a game.
// Explicit gestures and user-requested reports are not unsolicited speech.
export class SpeechPace {
  private times: number[] = [];
  private work: number[] = [];
  private restUntil = 0;
  afterChat(now:number) { this.restUntil = now + 60_000; }

  event(prefs: RemarkPreferences, now:number, adaptive:boolean, often:boolean, spend = false) {
    if (!adaptive) return spend ? this.take(prefs, now, false) : this.ready(prefs, now, false);
    this.work = this.work.filter(t => now-t < hour);
    if (this.work.length >= workEventLimits[often ? 'often' : 'normal'].hourly) return false;
    if (spend) this.work.push(now);
    return true;
  }
  private lastReturn = -Infinity;

  ready(prefs: RemarkPreferences, now: number, interval = true) {
    this.times = this.times.filter(t => now - t < hour);
    return now >= this.restUntil && (prefs.hourly === -1 || this.times.length < prefs.hourly) &&
      (!interval || now - (this.times.at(-1) ?? -Infinity) >= prefs.minSeconds * 1000);
  }
  take(prefs: RemarkPreferences, now: number, interval = true) {
    if (!this.ready(prefs, now, interval)) return false;
    this.times.push(now);
    return true;
  }

  // Only a spoken welcome spends a shared slot and starts its own cooldown.
  takeReturn(prefs: RemarkPreferences, now: number) {
    if (now - this.lastReturn < hour || !this.take(prefs, now)) return false;
    this.lastReturn = now;
    return true;
  }
}
