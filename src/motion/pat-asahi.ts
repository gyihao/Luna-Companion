// SPDX-License-Identifier: MPL-2.0
import type { AsahiManifest, Helper, Sprites } from './asahi'
import type { Pose } from './behavior'
import type { UpperMotion } from './portrait'
import { applyPatExpression } from './pat-expression'

type PatArt = NonNullable<AsahiManifest['pat']>
export type PatFrame = {
  active: boolean; elapsed: number; phase: 'idle' | 'look' | 'reach' | 'pat' | 'leave'
  arm: boolean; face: Helper['face']; speech: number; reserved?: number
  stroke: number
  x: number; y: number; width: number; height: number; alpha: number; angle: number
}

export const resting: PatFrame = {
  active: false, elapsed: 0, phase: 'idle', arm: false, face: 'focus', speech: 0, stroke: 0,
  x: 0, y: 0, width: 0, height: 0, alpha: 0, angle: 0,
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k
function ease(a: number, b: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}
const reachAt = .46, returnAt = 1.98
const pulse = (t: number, a: number, peak: number, end: number) =>
  ease(a, peak, t) * (1 - ease(peak, end, t))

// The elbow remains fixed to the sleeve. Open the hand a little higher on
// approach, follow the first bounce, then give the second a lighter touch.
// All angles return to zero during the registered ASAHI-19 contact.
function strokeAt(t: number) {
  if (t < reachAt || t >= returnAt) return 0
  const d = t - reachAt
  // Approach from above and lift before giving the sleeve back to the pen.
  // The direction changes only at the free end of the forearm (study 02 C).
  return -.064 * (1 - ease(0, .126, d)) + .026 * pulse(d, .038, .145, .322)
    - .021 * pulse(t, reachAt, .68, .91)
    + .023 * pulse(t, .74, .99, 1.20)
    + .017 * pulse(t, 1.29, 1.49, 1.68)
    - .016 * ease(1.70, 1.94, t) - .060 * ease(-.146, 0, t - returnAt)
}

export type PatMode = 'complete' | 'encourage' | 'manual' | 'welcome'

// All positions are relative to the registered upper body, never to the
// shortened seated texture.
export class AsahiPat {
  private time = 0
  private readonly from: Helper
  constructor(readonly parentId: string, helper: Helper, drop: number, private art: PatArt,
              readonly mode: PatMode = 'complete') {
    this.from = { ...helper, y: helper.y - drop }
  }

  step(dt: number, speech: number, original = false): PatFrame {
    const t = this.time += dt
    if (t >= 2.6) return resting
    const a = this.art.contact
    const phase = t < reachAt ? 'look' : t < 1 ? 'reach' : t < returnAt ? 'pat' : 'leave'
    const arm = phase === 'reach' || phase === 'pat'
    const right = this.from.x > 543
    const overTop = right && this.from.y < 360
    const face = phase === 'look' ? this.from.face : phase === 'reach' ? 'blink' : 'happy'
    const f: PatFrame = {
      active: true, elapsed: t, phase, arm, face, speech: Math.min(1, Math.max(0, speech)),
      stroke: original ? 0 : strokeAt(t),
      reserved: this.from.slot,
      x: a.x, y: a.y, width: a.width, height: a.height, alpha: 1, angle: 0,
    }
    const approach = 11, dip = 23
    const stretch = (dy: number) => a.height + dy * .44
    if (t < 1) {
      const settle = ease(0, .46, t)
      const reach = ease(.46, 1, t)
      const size = mix(282 * this.from.scale, 282, settle)
      f.width = size
      f.height = mix(size, stretch(approach), reach)
      f.alpha = mix(this.from.alpha, 1, settle)
      f.angle = this.from.angle * (1 - settle)
      if (right && overTop) {
        // High on the right: glide smoothly over the head/shoulder into the contact lane.
        const across = ease(.08, .82, t)
        const lift = Math.sin(Math.PI * across)
        const down = ease(.45, 1, t)
        f.x = mix(this.from.x - size / 2, a.x, across)
        f.y = mix(this.from.y - size / 2, a.y + approach, down) - 64 * lift
        f.angle += -.09 * lift
      } else if (right) {
        // Take the long way round under the book. Dip before crossing the
        // support hand, then turn up again only after clearing the nib.
        const across = ease(.105, .846, t)
        const down = ease(0, .246, t)
        const up = ease(.565, 1, t)
        f.x = mix(this.from.x - size / 2, a.x, across)
        f.y = mix(this.from.y - size / 2, 876, down) - (876 - a.y - approach) * up
          + 34 * Math.sin(Math.PI * across)
        f.angle += .115 * Math.sin(Math.PI * across) - .048 * Math.sin(Math.PI * up)
      } else {
        const arc = Math.sin(Math.PI * settle)
        f.x = mix(this.from.x - size / 2, a.x + 8, settle) + 21 * arc - 8 * reach
        f.y = mix(this.from.y - size / 2, a.y + 108, settle) - (108 - approach) * reach
        f.angle += .062 * arc - .036 * Math.sin(Math.PI * reach)
      }
    } else if (f.arm) {
      // Two tiny soft rebounds, compressing from the feet. The first peak
      // holds the exact ASAHI-19 contact at (-13,580), 282 by 273.
      const release = approach * (1 - ease(1, 1.2, t)) +
        10 * ease(1.29, 1.46, t) * (1 - ease(1.46, 1.66, t)) +
        dip * ease(1.72, 1.98, t)
      f.y += release
      f.height = stretch(release)
    } else if (this.mode === 'encourage' || this.mode === 'manual' || this.mode === 'welcome') {
      // Stay visible and smoothly arc back out to a friendly nearby flight spot.
      const hop = ease(1.98, 2.26, t)
      const glide = ease(2.14, 2.6, t)
      f.x += 18 * hop + 96 * glide
      f.y += dip - (dip + 54) * hop - 118 * glide - 26 * Math.sin(Math.PI * glide)
      f.height = mix(stretch(dip), 282, hop)
      f.angle = .09 * hop - .06 * glide
      f.alpha = 1
    } else {
      const hop = ease(1.98, 2.23, t)
      const away = ease(2.23, 2.56, t)
      f.x += 24 * hop + 9 * away
      f.y += dip - (dip + 60) * hop + 24 * away
      f.height = mix(stretch(dip), 282, hop)
      f.angle = .108 * hop
      f.alpha = 1 - ease(2.22, 2.54, t)
    }
    return f
  }
}

// Return the small lateral impulse for the existing hair and bow motion.
// A paused frame may be painted again, but must never impart another impulse.
export function poseForPat(p: Pose, f: PatFrame, original = false, dt = 0) {
  if (!f.active) return 0
  const t = f.elapsed
  const turn = ease(.04, .44, t) * (1 - ease(1.98, 2.49, t))
  const weight = p.balance ?? 0
  const reach = ease(.26, .94, t) * (1 - ease(1.68, 2.23, t))
  const follow = ease(.88, 1.24, t) * (1 - ease(1.24, 1.70, t))
  p.balance = mix(weight, original ? 0 : weight * .32 - .13 - .19 * reach - .08 * follow, turn)
  p.tilt = mix(p.tilt, -.23, turn)
  p.nod = mix(p.nod, .74, turn) + .10 * ease(1.12, 1.29, t) * (1 - ease(1.29, 1.58, t))
  let tug = 0
  if (!original) {
    p.tilt += turn * (.031 * (p.breath ?? 0) - .042 * follow)
    p.nod += .046 * ease(1.43, 1.60, t) * (1 - ease(1.60, 1.90, t))
    const back = t > (reachAt + returnAt) / 2
    const d = t - (back ? returnAt : reachAt)
    if (!f.arm && p.holding) {
      const hand = back ? 1 - ease(0, .17, d) : ease(-.13, 0, d)
      if (hand) {
        const pen = p.writing ?? { x: 0, y: 0, lean: 0 }
        p.writing = { ...pen, x: pen.x - 4.5 * hand, y: pen.y - 4 * hand, contact: false }
      }
    }
    const lag = back ? d + .088 : d
    p.balance += (back ? .14 : -.205) * pulse(lag, .028, .165, .425)
    if (dt > 0) tug = (back ? 2.1 : -3.2) * (1 - Math.exp(-dt / .065)) *
      (pulse(lag, .025, .10, .20) - .32 * pulse(lag, .172, .255, .395))
  }
  if (f.arm) p.writing = undefined
  applyPatExpression(p, t, f.speech)
  return tug
}

// Only the two hand changes use these tapered, warm strokes. Draw into the
// helper overlay after the sleeve, outside the portrait and its hit mask.
export function paintPatLines(c: CanvasRenderingContext2D, f: PatFrame, drop: number) {
  if (!f.active) return
  const back = f.elapsed > (reachAt + returnAt) / 2
  const d = f.elapsed - (back ? returnAt : reachAt)
  if (d <= -.10 || d >= .188) return
  const [x, y, a, b, ex, ey] = back ? [84, 566, 258, 512, 398, 622] : [373, 605, 236, 493, 58, 567]
  c.save()
  c.translate(0, drop)
  c.lineJoin = 'round'
  c.shadowColor = '#8a394ebd'
  c.shadowBlur = 3
  c.shadowOffsetY = 1.6
  c.fillStyle = '#fff5d9'
  c.strokeStyle = '#a46455ad'
  c.lineWidth = 1.35
  function ribbon(age: number, offset: number, radius: number, opacity: number) {
    const alpha = opacity * ease(-.10, -.006, age) * (1 - ease(.043, .166, age))
    if (!alpha) return
    const from = ease(-.035, .165, age), to = ease(-.10, .087, age)
    c.globalAlpha = alpha
    c.beginPath()
    for (let i = 0; i <= 48; i++) {
      const u = 1 - Math.abs(i - 24) / 24
      const p = from + (to - from) * u, q = 1 - p
      const dx = (a - x) * q + (ex - a) * p, dy = (b - y) * q + (ey - b) * p
      const r = (offset + Math.sin(u * Math.PI) * radius * (i > 24 ? -1 : 1)) / Math.hypot(dx, dy)
      c.lineTo(x * q * q + 2 * a * q * p + ex * p * p - dy * r,
        y * q * q + 2 * b * q * p + ey * p * p + dx * r)
    }
    c.closePath()
    c.stroke()
    c.fill()
  }
  ribbon(d, 0, 3.1, .94)
  ribbon(d - .022, back ? -12 : 12, 1.4, .56)
  c.restore()
  return back ? 'return' : 'reach'
}

// On interruption the hand and expression already belong to the next action.
// Only the non-interactive guest gets a short, downward fade, never a new beat.
export function withdrawPat(previous: PatFrame, dt: number): PatFrame {
  const k = Math.max(0, dt) / .14
  const alpha = previous.alpha - k
  if (alpha <= 0) return resting
  return { ...previous, arm: false, stroke: 0, alpha, x: previous.x + 4 * k, y: previous.y + 17 * k }
}

export function paintPat(c: CanvasRenderingContext2D, f: PatFrame, sprites: Sprites,
                         foreground: HTMLCanvasElement, drop: number, motion?: UpperMotion) {
  c.save()
  c.translate(0, drop)
  // The forearm and its guest share the torso's small change of balance.
  // Ease into that coordinate system on arrival and out again on departure.
  if (motion) {
    const k = ease(.08, .46, f.elapsed) * (1 - ease(1.98, 2.34, f.elapsed))
    const w = motion.weight * k, r = motion.roll * k
    c.transform(1, r, -w, 1, motion.pivot * w, -543 * r)
  }
  c.save()
  c.globalAlpha = f.alpha
  c.translate(f.x + f.width / 2, f.y + f.height / 2)
  c.rotate(f.angle)
  const img = sprites[f.face] ?? sprites.effort
  c.drawImage(img, -f.width / 2, -f.height / 2, f.width, f.height)
  c.restore()
  // Foreground contains pat -> support -> folio. The guest stays separate
  // so its shoes may extend beyond the seated join at y=831.
  if (f.arm) c.drawImage(foreground, 0, 0)
  c.restore()
}
