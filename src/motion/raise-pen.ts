// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

export type RaiseKind = 'think' | 'direct'
export const raiseSpan = { think: 3.90, direct: 3.36 }

const mix = (from: number, to: number, k: number) => from + (to - from) * k
function ease(a: number, b: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}
function arc(t: number, a: number, b: number, c: number, d: number) {
  return ease(a, b, t) * (1 - ease(c, d, t))
}

// Each grip has its own painted arm. Keep the pose local to this frame so a
// touch or a task result can take the hand back without another event.
export function poseForRaise(p: Pose, kind: RaiseKind, t: number) {
  const end = raiseSpan[kind], lift = .30, back = end - .36
  if (!p.holding || p.patSmile || p.facePatch || p.speech || !(t >= 0 && t < end)) return
  const direct = kind === 'direct'
  p.state = direct ? '举笔指挥' : '举笔思考'
  // A blink covers the lift. Natural blinks still get through during the hold.
  p.blink = Math.max(p.blink, arc(t, .188, .279, .329, .46))
  const eyes = arc(t, .04, .50, back - .25, back + .19)
  const face = arc(t, .14, .62, back - .16, end)
  // One clear cue and two lighter echoes. A longer breath before the last
  // tap keeps the wrist from reading as a metronome.
  const point = direct ? arc(t, .81, .99, .99, 1.22)
    + .86 * arc(t, 1.36, 1.54, 1.54, 1.81)
    + .69 * arc(t, 2.08, 2.27, 2.27, 2.57) : 0
  p.gazeX = mix(p.gazeX, direct ? -.42 : -.85, eyes)
  p.gazeY = mix(p.gazeY, direct ? .13 : .76, eyes)
  p.reading = mix(p.reading ?? 0, direct ? 0 : .64, eyes)
  p.page = mix(p.page ?? 0, direct ? 0 : .64, eyes)
  p.nod = mix(p.nod, 0, arc(t, .10, .61, back - .10, end)) + .17 * point
  p.tilt = mix(p.tilt, direct ? 0 : -.63, face)
  let drift = 0
  if (!direct && t > 1 && t < back) {
    // Let the pen ease away from the chin first. The head follows the
    // hand, the shoulder follows the head, then all three settle to read.
    drift = -.014 * arc(t, 1, 1.56, 1.56, 2.24) + .010 * arc(t, 2.24, 2.76, 2.76, 3.35)
    const head = arc(t, 1.12, 1.73, 1.73, 2.41) - .74 * arc(t, 2.41, 2.92, 2.92, 3.50)
    const shoulder = arc(t, 1.24, 1.86, 1.86, 2.52) - .60 * arc(t, 2.52, 3.04, 3.04, back)
    p.tilt -= .15 * head
    p.nod += .18 * head
    p.balance = (p.balance ?? 0) - .14 * shoulder
    p.gazeX += .13 * arc(t, 1.88, 2.27, 2.78, 3.34)
  }
  p.smile = mix(p.smile, direct ? .96 : -.37, face)
  p.drowsiness = mix(p.drowsiness ?? 0, direct ? .43 : .24, eyes)
  p.blush = mix(p.blush, direct ? .21 : 0, face)
  p.brow = mix(p.brow, direct ? -.19 : -.44, face)
  // The open smile is a silent expression. Never create a speech line.
  const smile = direct ? arc(t, .31, .70, 1.12, back + .04) : 0
  p.mouth = mix(p.mouth, 0, face) + .42 * smile
  p.mouthShape = mix(p.mouthShape ?? 0, 0, face) + .68 * smile
  if (face || eyes) p.features = {
    iris: direct ? mix(1, .97, eyes) : 1, open: direct ? 1.35 * eyes : 0,
    slant: (direct ? 4.9 : .1) * eyes, width: mix(1, direct ? 1.14 : .71, face),
    depth: direct ? mix(1, 1.56, face) : 1, curl: direct ? 1.16 * face : 0,
    pout: direct ? 0 : .22 * face, tint: direct ? .1 * face : 0,
  }

  if (t >= lift - 1e-7 && t < back - 1e-7) {
    p.writing = undefined
    // Rotate the whole drawing around the elbow so the grip never slides.
    const angle = .032 * (1 - ease(lift, .44, t)) - .009 * arc(t, .36, .49, .49, .66)
      + drift - .036 * point + .029 * ease(back - .15, back, t)
    p.raisedPen = { kind, angle }
  } else {
    const k = t < lift ? ease(.13, lift, t) : 1 - ease(back, back + .19, t)
    if (k) {
      const tip = p.writing ?? { x: 0, y: 0, lean: 0 }
      p.writing = { ...tip, x: tip.x - 4 * k, y: tip.y - 6 * k, contact: false }
    }
  }
}
