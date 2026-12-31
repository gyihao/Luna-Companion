// SPDX-License-Identifier: MPL-2.0
import type { BehaviorScheduler } from './behavior-scheduler'
import type { ShortTermMoodSnapshot } from './mood-state'
import { teaDuration, type TeaLayers } from './tea'
import { TeaClock } from './tea-clock'
import { HoldClock, type Hold, type Speech } from './reactions/timing'

type Artwork = [HTMLImageElement, TeaLayers]
type Frame = {
  enabled: boolean
  interval?: number
  rest?: 'running' | 'paused'
  busy: boolean
  hovering: boolean
  mood: ShortTermMoodSnapshot
  blink: number
  speech?: Speech
  freeHands?: () => boolean
}
type Take = {
  manual: boolean
  issued: number
  start?: number
  images?: Artwork
  enteringBlink: number
  last: number
  rest: boolean
  timing: HoldClock
}
type Stage = {
  prepare(): Promise<Artwork>
  draw(art: Artwork, seconds: number, blink: number, hold?: Hold): string
  hide(failed: boolean): void
}

// Keep tea outside the nine dialogue cues. It borrows their stage, but
// never occupies a conversation, timer or work slot while loading or playing.
export class TeaBreak {
  private clock: TeaClock
  private take?: Take
  private requested = false

  constructor(scheduler: BehaviorScheduler, private stage: Stage) {
    this.clock = new TeaClock(scheduler)
  }

  get active() { return this.requested || !!this.take }
  get manualActive() { return !!this.take?.manual }

  request() {
    if (!this.take) this.requested = true
  }

  interrupt(failed = false) {
    this.requested = false
    this.clock.interrupt()
    if (!this.take) return
    this.take = undefined
    this.stage.hide(failed)
  }

  private async prepare(take: Take) {
    try {
      const images = await this.stage.prepare()
      if (take === this.take) take.images = images
    } catch {
      if (take === this.take) this.interrupt(true)
    }
  }

  step(now: number, { enabled, interval, rest, busy, hovering, mood, blink, freeHands, speech }: Frame) {
    const manual = this.requested
    this.requested = false
    const paused = rest === 'paused'
    const automatic = this.clock.step(now, {
      enabled, interval, resting: !!rest, paused, mood, busy: busy || manual || hovering || !!this.take,
    })
    if (busy || !Number.isFinite(now)) {
      if (this.take) this.interrupt()
      return
    }
    if (manual || automatic) {
      if (manual) this.clock.manual(now)
      // The cup has landed on the saucer at 4.97 s. Preserve the entire
      // lift, sip and descent, then leave time for the accompanying line.
      this.take = { manual, issued: now, last: now, enteringBlink: blink, rest: !!rest,
        timing: new HoldClock(manual ? 'manual' : 'idle', 5.02, teaDuration, teaDuration, 10) }
      void this.prepare(this.take)
      return
    }
    const take = this.take
    if (!take) return
    if ((!take.manual && (!enabled || hovering || paused || (take.rest && !rest))) ||
        now < take.last || now - take.last > .5 || (take.start === undefined && now - take.issued > 1.9)) {
      this.interrupt()
      return
    }
    take.last = now
    if (!take.images || (freeHands && !freeHands())) return
    if (freeHands && take.start === undefined) take.enteringBlink = blink
    take.start ??= now
    const { clock: seconds, hold } = take.timing.sample(now - take.start, speech)
    if (seconds >= teaDuration) {
      this.interrupt()
      return
    }
    try {
      return this.stage.draw(take.images, seconds, take.enteringBlink, hold)
    } catch {
      this.interrupt(true)
      return
    }
  }
}
