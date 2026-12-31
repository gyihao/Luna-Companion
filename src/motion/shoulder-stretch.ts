// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'
import { lifeSeconds } from '../shared/life-intervals'
import type { BehaviorScheduler } from './behavior-scheduler'
import type { ShortTermMoodSnapshot } from './mood-state'
import { HoldClock, moveHold, type Speech } from './reactions/timing'

const duration = 2.8
const ease = (t: number) => {
  const u = Math.min(1, Math.max(0, t))
  return u * u * (3 - 2 * u)
}

// Edit only this frame's copy. S01 is an absolute pose, including its
// breathing value. Let the ordinary blink and breath clocks run underneath.
export function applyStretch(p: Pose, elapsed: number) {
  if (!(elapsed >= 0 && elapsed < duration)) return
  const lift = ease(elapsed / 1.1) * ease((duration - elapsed) / 1.55)
  const eyes = ease((elapsed - .27) / .39) * ease((1.96 - elapsed) / .51)
  const smile = ease((elapsed - .20) / .82) * ease((duration - elapsed) / 1.15)
  p.state = '轻舒肩'
  p.stretch = lift
  p.breath += (3.4 - p.breath) * lift
  p.nod += (.36 - p.nod) * lift
  p.tilt += (-.14 - p.tilt) * lift
  p.smile += (.38 - p.smile) * smile
  p.gazeX *= 1 - lift
  p.gazeY *= 1 - lift
  p.blink = Math.max(p.blink, eyes)
}

// Only the visible, unoccupied actor accumulates time. No wall clock,
// background timer, replay queue or extra asset is needed for this beat.
export class ShoulderStretch {
  private previous?: number
  private clearSince?: number
  private remaining?: number
  private start?: number
  private manual = false
  private timing?: HoldClock

  private interval?: number

  constructor(private scheduler: BehaviorScheduler) {}

  get active() { return this.start !== undefined }
  get manualActive() { return this.manual }

  request(now: number) {
    if (this.active || !Number.isFinite(now)) return
    this.start = this.previous = now
    this.manual = true
  }

  interrupt() {
    this.start = this.previous = this.clearSince = undefined
    this.timing = undefined
    this.manual = false
  }

  step(p: Pose, now: number, enabled: boolean, busy: boolean, hovering: boolean, mood: ShortTermMoodSnapshot,
       freeHands?: () => boolean, seconds?: number, speech?: Speech) {
    const interval = lifeSeconds('stretchSeconds', seconds)
    if (this.interval !== interval) {
      this.interval = interval
      this.remaining = this.clearSince = this.previous = undefined
    }
    const dt = now - (this.previous ?? now)
    if (!enabled) this.remaining = undefined
    if ((!this.manual && (!enabled || hovering)) || busy || (!freeHands && (p.holding || p.state !== '静静相伴')) ||
        !Number.isFinite(now) || dt < 0 || dt > (this.active ? .5 : 2) ||
        (!this.manual && (mood.lastTouchAge < 4 || (mood.phase !== 'calm' && mood.phase !== 'warm')))) {
      this.interrupt()
      return
    }
    this.previous = now
    if (this.start === undefined) {
      this.clearSince ??= now
      this.remaining ??= interval
      this.remaining = Math.max(0, this.remaining - dt)
      if (this.remaining > 1e-6 || now - this.clearSince < 4) return
      const cooldowns = this.scheduler.cooldowns
      if (!cooldowns.ready('daily', now) || !cooldowns.ready('return', now) || !cooldowns.ready('desktop', now) ||
          !this.scheduler.claimBreak('stretch', duration)) return
      this.start = now
    }
    // Spend the opportunity at onset, even if a higher-priority cue follows.
    // A manual stretch likewise leaves a full interval before the next one.
    this.remaining = undefined
    if (freeHands && !freeHands()) {
      this.start = now
      return
    }
    this.timing ??= new HoldClock(this.manual ? 'manual' : 'idle', 2.25, duration, duration, 3.8)
    const { clock: elapsed, hold } = this.timing.sample(now - this.start, speech)
    if (elapsed >= duration) return this.interrupt()
    applyStretch(p, elapsed)
    if (hold) moveHold(p, hold, 0)
  }
}
