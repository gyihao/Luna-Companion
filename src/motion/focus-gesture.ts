// SPDX-License-Identifier: MPL-2.0
import type { FocusGesture } from '../shared/focus-timer'
import { laugh, remind } from '../shared/reaction-cues'
import type { Pose } from './behavior'

function ease(t: number) {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

// Only a short performance lives here. The renderer owns the line and the
// main process owns the countdown, even if the actor never gets a frame.
export class FocusPerformance {
  private event?: FocusGesture
  private shown = false
  private at = 0

  get active() { return !!this.event }

  begin(event: FocusGesture, now: number) {
    this.event = event
    this.shown = false
    this.at = now
    if (event.cue === 'focusEnd' || event.cue === 'schedule') return remind
    if (event.cue === 'restEnd') return laugh
  }

  end(interrupted: boolean) {
    const event = this.event
    this.event = undefined
    event?.end(interrupted || !this.shown)
  }

  afterDraw(poseVisible: boolean) {
    if (this.shown || !this.event || (this.event.cue !== 'start' && !poseVisible)) return
    this.shown = true
    this.event.show()
  }

  // The start borrows only the head of the current standing or seated pose.
  // A single dip and blink settle back onto the unmodified breathing cycle.
  nod(p: Pose, now: number) {
    if (this.event?.cue !== 'start') return
    const t = (now - this.at) / 1000
    if (t < 0 || t >= 1.2) return this.end(false)
    const dip = ease((t - .07) / .33) * ease((.89 - t) / .41)
    const soften = ease(t / .27) * ease((1.2 - t) / .46)
    const blink = ease((t - .16) / .13) * ease((.58 - t) / .20)
    p.state = '专注颔首'
    if (p.holding) {
      p.page = p.reading = (p.page ?? 0) * (1 - soften)
      p.gazeY *= 1 - soften
      p.nod *= 1 - soften
    }
    p.gazeX *= 1 - soften
    p.gazeY += (.24 - p.gazeY) * dip
    p.nod += (.84 - p.nod) * dip
    p.smile += (.65 - p.smile) * soften
    p.blink = Math.max(p.blink, blink)
  }
}
