// SPDX-License-Identifier: MPL-2.0
import type { BehaviorScheduler } from './behavior-scheduler'
import { lifeSeconds } from '../shared/life-intervals'
import type { ShortTermMoodSnapshot } from './mood-state'

type TeaFrame = {
  enabled: boolean
  interval?: number
  busy: boolean
  resting: boolean
  paused?: boolean
  mood: ShortTermMoodSnapshot
}

const restCooldown = 10 * 60

// Actor seconds only. A true result is a single opportunity, consumed even
// when the player loses the stage before the cup is ready.
export class TeaClock {
  private previous?: number
  private clearSince?: number
  private remaining?: number
  private interval?: number
  private resting = false
  private restAt?: number

  constructor(private scheduler: BehaviorScheduler, private random = Math.random) {}

  interrupt() {
    this.previous = this.clearSince = this.restAt = undefined
  }

  reset() {
    this.interrupt()
    this.remaining = undefined
    this.resting = false
  }

  manual(now: number) {
    if (!Number.isFinite(now)) return
    this.interrupt()
    this.remaining = undefined
    this.scheduler.cooldowns.start('tea-rest', now, restCooldown)
  }

  step(now: number, { enabled, interval, busy, resting, paused, mood }: TeaFrame): boolean {
    if (!enabled || !Number.isFinite(now)) {
      this.reset()
      this.resting = resting
      return false
    }
    const seconds = lifeSeconds('teaSeconds', interval)
    if (seconds !== this.interval) {
      this.interval = seconds
      this.remaining = this.previous = this.clearSince = undefined
    }
    const dt = now - (this.previous ?? now)
    const gap = dt < 0 || dt > 2
    this.previous = now
    const cooldowns = this.scheduler.cooldowns
    if (resting !== this.resting) {
      this.resting = resting
      this.restAt = this.clearSince = undefined
      // A missed roll counts too. Keep a paused rest in the same round
      // and ignore a quick stop/start even after a very long break.
      if (!resting) cooldowns.start('tea-resume', now, 60)
      else if (!gap && !paused && cooldowns.ready('tea-rest', now) &&
          cooldowns.ready('tea-resume', now)) {
        cooldowns.start('tea-rest', now, restCooldown)
        if (this.random() < .35) this.restAt = now + 20 + 25 * this.random()
      }
    }
    if (gap || paused) this.restAt = undefined
    const restDue = this.restAt !== undefined && now >= this.restAt
    if (restDue) this.restAt = undefined
    if (gap || paused || busy || mood.lastTouchAge < 4 || (mood.phase !== 'calm' && mood.phase !== 'warm') ||
        !cooldowns.ready('daily', now) || !cooldowns.ready('return', now) ||
        !cooldowns.ready('desktop', now) || !cooldowns.ready('stretch', now)) {
      this.clearSince = undefined
      return false
    }
    this.clearSince ??= now

    // The break replaces the ordinary clock, so even a very long break
    // only has one chance. An unavailable stage at that instant skips it.
    if (resting) {
      if (!restDue) return false
    } else {
      this.remaining ??= seconds
      if (now > this.clearSince) this.remaining = Math.max(0, this.remaining - dt)
      if (this.remaining > 0) return false
    }
    if (now - this.clearSince < 4) return false
    this.remaining = undefined
    // The ordinary clock already enforces its full configured wait. Only
    // the extra Pomodoro opportunity needs the ten-minute guard.
    if (!this.scheduler.claimBreak('tea', 0)) return false
    cooldowns.start('tea-rest', now, restCooldown)
    return true
  }
}
