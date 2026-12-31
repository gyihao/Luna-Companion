// SPDX-License-Identifier: MPL-2.0
import type { CompanionshipContext } from '../../shared/companionship'
import type { ReactionId } from '../../shared/reaction-cues'
import type { Pose } from '../behavior'
import type { DesktopSource, Moment } from '../daily'
import { durations, timeForPose } from './acting'
import type { ReactionVariant } from './variants'

export type Speech = CompanionshipContext['speech']
export type Source = Moment | DesktopSource | 'chat' | 'manual' | 'focus' | 'entertainment'
export type Hold = { time: number; remaining: number; voice: number; fade?: number }

// Pause the drawing clock at an open-eyed accent. 06/07 have already
// finished rubbing and laughing here, 08 has already raised her gaze.
const pause = [.51, .476, .46, .555, .48, .805, .66, .59, .49]
  .map((u, id) => timeForPose(id, u) * durations[id])
const silent = [3.2, 3.6, 4.1, 3.4, 4.6, 3.1, 2.7, 4.8, 3.2]
const maximum = [6, 7, 9, 6, 10, 3.9, 4.3, 11, 5.2]

function matches(source: Source, kind: string) {
  if (source === 'chat') return kind === 'reply'
  if (source === 'manual') return kind === 'motion'
  if (source === 'idle') return kind === 'motion' || kind === 'companion' || kind === 'idle'
  if (source === 'entertainment' || source === 'focus') return kind === source
  if (source === 'done' || source === 'concern') return kind === 'work' || kind === 'normal'
  return false
}

// One clock per visible cue. A late, unrelated line cannot renew a pose.
// Keeping the old timebase outside the accent preserves the full entrance
// and release, including wrist contacts and the blink back into the book.
export class HoldClock {
  private serial?: number
  private voiceEnd = 0
  private release: number
  private naturalEnd?: number

  constructor(private source: Source, private at: number, private duration: number,
              silentSeconds: number, private cap: number, private easeHold = false) {
    this.release = at + Math.max(0, silentSeconds - duration)
  }

  sample(elapsed: number, speech?: Speech) {
    if (this.serial !== undefined && this.serial !== speech?.serial) {
      this.voiceEnd = 0
      this.naturalEnd ??= this.release
      this.release = Math.min(this.release, Math.max(this.at, elapsed + .16))
    } else if (this.serial === undefined && speech && elapsed <= Math.min(.38, this.at) &&
        matches(this.source, speech.kind) && Number.isFinite(speech.seconds)) {
      this.serial = speech.serial
      this.voiceEnd = elapsed + Math.min(speech.length / 6.4 + .16, speech.seconds)
      this.release = this.at + Math.max(0, Math.min(this.cap, speech.seconds + elapsed) - this.duration)
    }
    let clock = Math.min(elapsed, this.at) + Math.max(0, elapsed - this.release)
    // Ease only the edges of a real pause. Never stretch an entire gesture.
    if (this.easeHold && this.release > this.at) {
      if (elapsed < this.at) {
        const x = Math.max(0, 1 + (elapsed-this.at)/.115)
        clock += .115*x*x*(1-x)
      } else if (elapsed >= this.release) {
        const span = Math.min(.14, .58*(this.duration-this.at))
        const x = Math.min(1, (elapsed-this.release)/span)
        clock -= span*x*(1-x)*(1-x)
      }
    }
    const hold: Hold | undefined = elapsed > this.at && elapsed < this.release
      ? { time: elapsed - this.at, remaining: this.release - elapsed, voice: this.voiceEnd - elapsed } : undefined
    if (hold && this.easeHold && this.naturalEnd !== undefined)
      hold.fade = ease((this.naturalEnd-elapsed)/.56)*ease(hold.remaining/.16)
    return { clock, hold }
  }
}

export function gestureClock(id: ReactionId, source: Source, variant?: ReactionVariant) {
  // Brief illustrated eyes and protected approval cues never become long holds.
  const brief = variant === 'dot_shock' || variant === 'aggrieved'
  const chosen = source === 'manual' || source === 'chat'
  const automatic = source === 'idle' || source === 'approach'
  const touch = source === 'pat' || source === 'rub' || source === 'poke' || source === 'tease' || source === 'sulk'
  const base = durations[id]
  const quiet = chosen ? silent[id] : base + (automatic ? .95 : touch ? .35 : 0)
  const cap = brief ? base + .35 : maximum[id]
  return new HoldClock(source, pause[id], base, Math.min(quiet, cap), cap, true)
}

function ease(t: number) {
  const k = Math.max(0, Math.min(1, t))
  return k*k*(3-2*k)
}

// Nine poses share one slow weight shift with their sleeves. Cheek and
// chin contacts have less travel than an unsupported arm or open palm.
const travel = [6.8, 5.4, 4.3, 7.6, 7, 4.2, 5.7, 4.6, 6.1]
const firstBlink = [1.73, 2.04, 1.82, 1.64, 1.95, 2, 2.5, 2.23, 1.7]
export function gestureMotion(id: number, p: Pose, h: Hold, delay: number) {
  const t = h.time-delay
  const k = ease(t/.5)*(h.fade ?? ease(h.remaining/.56))
  const breath = k*Math.sin(t*1.83)
  const sway = k*(.76*Math.sin(1.42*t+.42*id)+.24*Math.sin(2.34*t))
  p.breath += .86*breath
  p.nod -= .115*breath
  p.tilt += .009*travel[id]*sway
  if (!delay && !p.facePatch) {
    for (let start = firstBlink[id]; start+.64 < h.time+h.remaining; start += 3.94) {
      const x = t-start
      const blink = ease(x/.076)*ease((.211-x)/.117)
      if (blink) { p.blink = blink; p.eyeAccent = undefined }
    }
  }
  return travel[id]*sway
}

export function closingBlink(left: number) {
  return ease((.111-left)/.086)*ease((.159+left)/.13)
}

// Tea and shoulder stretch retain their existing performance.
export function moveHold(p: Pose, h: Hold, delay: number) {
  const t = h.time - delay
  const k = ease(t/.24) * ease((h.remaining+delay)/.28)
  const breath = Math.sin(t * 1.94)
  const glance = ease((t-1.28)/.21) * ease((2.76-t)/.32)
  p.breath += .63 * k * breath
  p.tilt += .067 * k * Math.sin(1.53*t)
  p.nod += .056 * k * (breath + .55*glance)
  p.gazeX += .108 * k * glance
  p.gazeY += .061 * k * glance
  if (p.facePatch) return
  // The longer look toward the viewer follows the first blink.
  const b = (t - 1.08) % 3.56
  const blink = ease(b/.073)*ease((.196-b)/.101)
  if (blink && h.remaining + delay + b >= .38) {
    p.blink = blink
    p.eyeAccent = undefined
  }
  const syllable = Math.max(0, Math.sin(29*t + .7*Math.sin(11*t)))
  const voice = ease((h.voice+delay)/.25) * ease((Math.cos(5.9*t)+.76)/.4)
  p.mouth += k * (.33 * syllable * voice - p.mouth)
  p.mouthShape = (p.mouthShape ?? 0)*(1-k) + .34 * k * voice * Math.sin(14*t)
}
