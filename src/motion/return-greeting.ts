// SPDX-License-Identifier: MPL-2.0
import type { ReturnKind } from '../shared/types'
import type { Pose } from './behavior'
import type { BehaviorCooldowns } from './behavior-scheduler'
import type { ShortTermMoodSnapshot } from './mood-state'

function ease(t: number) {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

// A return only borrows the face of the current drawing. The host
// owns absence detection and any line. Nothing is queued for a later frame.
export class ReturnGreeting {
  private cue?: { at: number; long: boolean; suppressBlink: boolean }
  constructor(private cooldowns: BehaviorCooldowns) {}

  get active() { return !!this.cue }
  interrupt() { this.cue = undefined }

  start(kind: ReturnKind, now: number, mood: ShortTermMoodSnapshot, suppressBlink = false) {
    if (this.cue || !Number.isFinite(now) || mood.lastTouchAge < 1.2 ||
        (mood.phase !== 'calm' && mood.phase !== 'warm') ||
        !this.cooldowns.ready('daily', now) || !this.cooldowns.ready('return', now)) return false
    this.cue = { at: now, long: kind === 'long', suppressBlink }
    // Local protection against a repeated delivery, independent of the
    // host's much longer quiet period. Never delay touch or approval cues.
    this.cooldowns.start('return', now, 10)
    return true
  }

  apply(p: Pose, now: number) {
    if (!this.cue) return
    const { long, at, suppressBlink } = this.cue
    const t = now - at
    const duration = long ? 1.95 : 1.6
    if (t < 0 || t >= duration) return this.interrupt()

    // Eyes lead the head. A single small dip follows recognition, with the
    // smile lingering just past it. Blend into a blink already in progress.
    const easeOut = ease((duration - t) / .48)
    const eyes = ease(t / .18) * easeOut
    const lift = ease((t - .09) / .27) * easeOut
    const dip = ease((t - .43) / .27) * ease((1.11 - t) / .34)
    const lids = ease((t - .48) / .15) * ease(((long ? 1.06 : .97) - t) / .18)
    const smile = ease((t - .24) / .36) * easeOut
    p.state = '抬眸相迎'
    if (p.holding) p.page = p.reading = (p.page ?? 0) * (1 - eyes)
    p.gazeX *= 1 - eyes
    p.gazeY += (-.28 - p.gazeY) * eyes
    p.brow += .31 * eyes * ease((.69 - t) / .38)
    p.tilt += (.30 - p.tilt) * lift
    p.nod += (-.35 - p.nod) * lift + (long ? .86 : .74) * dip
    p.smile += ((long ? .95 : .82) - p.smile) * smile
    p.blush = Math.max(p.blush, (long ? .21 : .13) * smile)
    // Waking from quiet rest already has its own eye opening. Don't
    // immediately close them a second time to acknowledge the return.
    if (!suppressBlink && lids > 0) {
      p.eyeAccent = 'laugh'
      p.lidArt = 'gentle'
      p.blink = Math.max(p.blink, lids)
    }
  }
}
