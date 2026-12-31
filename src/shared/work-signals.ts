// SPDX-License-Identifier: MPL-2.0
import type { AgyUsageSummary, PlatformPulse, QuotaBand, QuotaCue, WatcherPulse } from './types'

const bands: QuotaBand[] = ['ample', 'falling', 'low', 'empty']
export function quotaBand(n?: number): QuotaBand | undefined {
  if (n === undefined || !Number.isFinite(n) || n < 0 || n > 1) return
  return n === 0 ? 'empty' : n <= .2 ? 'low' : n < .5 ? 'falling' : 'ample'
}

// One response can contain several windows. Remember all of them, but give
// the actor a single cue, prioritising changes and then the least headroom.
export class WorkSignals {
  private sequence = 0
  private last = new Map<string, QuotaBand>()
  get watermark() { return this.sequence }
  resetQuota() { this.last.clear() }
  watcher(source: 'codex' | 'antigravity', events: WatcherPulse[] = []): PlatformPulse[] {
    return events.map(e => ({ ...e, parentId: source + '/' + e.parentId, seq: ++this.sequence }))
  }
  refresh(result: AgyUsageSummary): PlatformPulse[] {
    if (!result.available) return []
    const next = new Map<string, QuotaBand>()
    const limits = result.limits?.length ? result.limits :
      [{ group: '', window: '', remainingFraction: result.remainingFraction }]
    for (const { group, window, remainingFraction } of limits) {
      const band = quotaBand(remainingFraction)
      if (!band) continue
      const key = JSON.stringify([group, window])
      if (bands.indexOf(band) > bands.indexOf(next.get(key)!)) next.set(key, band)
    }
    let cue: QuotaCue | undefined
    for (const [key, band] of next) {
      const previous = this.last.get(key)
      const strong = previous ? previous !== band : band === 'low' || band === 'empty'
      this.last.set(key, band)
      if (!cue || (strong && !cue.strong) ||
          (strong === cue.strong && bands.indexOf(band) > bands.indexOf(cue.band)))
        cue = { kind: 'quota', band, strong }
    }
    return cue ? [{ ...cue, seq: ++this.sequence }] : []
  }
}
