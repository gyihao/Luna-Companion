// SPDX-License-Identifier: MPL-2.0
import type { LifeCue } from '../shared/life-cue'
import type { Pose } from './behavior'

function ease(v: number) {
  v = Math.max(0, Math.min(1, v))
  return v * v * (3 - 2 * v)
}

// Renderer time is in actor seconds. A pause never extends the interval.
// A fresh entry uses the existing held-page pose, without a work task,
// simulated pen strokes, an invitation callback or a journal operation.
export class LifeMoment {
  private current?: LifeCue
  private entered = 0
  private missed = false
  private visible = false

  step(now: number, cue: LifeCue | undefined, busy: boolean, _hover = false) {
    if (cue !== this.current) {
      this.current = cue
      this.missed = this.visible = false
    }
    if (!cue || now < cue.since || now >= cue.until) {
      this.visible = false
      return false
    }
    if (busy || cue.action === 'silent' || cue.action === 'ask') {
      this.visible = false
      if (cue.action !== 'read' && cue.action !== 'near' && cue.action !== 'gentle') this.missed = true
      return true
    }
    if (!this.visible && !this.missed && cue.until - now > 1) {
      this.entered = now
      this.visible = true
    }
    return true
  }

  apply(p: Pose, now: number) {
    const cue = this.current
    if (!this.visible || !cue || p.holding || now >= cue.until) return
    const t = now - this.entered, left = cue.until - now
    const k = ease(t / .62) * ease(left / .84)
    if (cue.action === 'read') {
      const line = (now - cue.since) % 3.75
      const glance = (now - cue.since) % 43
      const lift = ease((glance - 35) / .6) * ease((38 - glance) / .8)
      const page = k * (1 - lift)
      const edge = Math.min(t, left)
      p.blink = Math.max(p.blink, ease((edge - .06) / .1) * ease((.36 - edge) / .15))
      p.holding = edge >= .18
      p.page = p.reading = page
      p.gazeX = p.gazeX * (1 - k) + (.23 - .46 * ease(line / 3.35) * ease((3.75 - line) / .36)) * page
      p.gazeY = p.gazeY * (1 - k) + .88 * page
      p.nod += page * .74
      p.smile += lift * .38
      p.state = lift > .55 ? '书间抬眸' : '静静读页'
    } else {
      const near = cue.action === 'near'
      const soften = ease((t - .88) / .33) * ease((2.24 - t) / .49)
      p.gazeX *= 1 - k
      p.gazeY = p.gazeY * (1 - k) - (near ? .36 : .05) * k
      p.tilt += (near ? .91 : -.47) * k
      p.nod += near ? .87 * k : -.32 * k
      p.smile += k * (near ? .36 : .64)
      if (!near) { p.lidArt = 'gentle'; p.blink = Math.max(p.blink, soften) }
      p.state = near ? '期待摸头' : '安静陪伴'
    }
  }
}
