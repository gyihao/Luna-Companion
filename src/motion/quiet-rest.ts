// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

export type RestMode = 'manual' | 'away'
const smooth = (v: number) => {
  const x = Math.max(0, Math.min(1, v))
  return x * x * (3 - 2 * x)
}

// A face overlay on the existing idle breath. No timer or deferred callback.
export class QuietRest {
  private mode?: RestMode
  private previous?: number
  private start = 0
  private end = 0
  private weight = 0
  private release?: { at: number; weight: number }

  constructor(private random = Math.random) {}
  get waking() { return !!this.release }
  get closed() { return this.weight > 0 }
  interrupt() {
    this.mode = this.release = this.previous = undefined
    this.weight = 0
  }

  private schedule(now: number, mode: RestMode, first: boolean) {
    this.mode = mode
    const away = mode === 'away'
    const wait = away ? (first ? 2 + 2 * this.random() : 8 + 10 * this.random()) : 25 + 30 * this.random()
    this.start = now + wait
    this.end = this.start + (away ? 14 + 10 * this.random() : 4 + 3 * this.random())
  }

  apply(p: Pose, now: number, mode: RestMode | undefined, available: boolean) {
    const dt = now - (this.previous ?? now)
    if (!available || dt > 2 || dt < 0) return this.interrupt()
    this.previous = now
    if (mode !== this.mode) {
      if (this.closed) this.release = { at: now, weight: this.weight }
      this.mode = mode
      if (mode) this.schedule(now, mode, true)
    }
    if (this.release) {
      const age = now - this.release.at
      this.weight = this.release.weight * smooth(1 - age / .32)
      // Leave room for the return nod before ordinary blinks can resume.
      if (age >= 1.2) this.release = undefined
      else p.blink = 0
    } else if (mode) {
      if (now >= this.end) this.schedule(now, mode, false)
      this.weight = smooth((now - this.start) / .48) * smooth((this.end - now) / .42)
    }
    if (!this.weight) return
    p.state = '静谧闭目'
    p.lidArt = 'still'
    p.blink = this.release ? this.weight : Math.max(this.weight, p.blink)
    p.tilt += (.68 - p.tilt) * this.weight
    p.nod += (.42 - p.nod) * this.weight
    p.smile += (.22 - p.smile) * this.weight
  }
}
