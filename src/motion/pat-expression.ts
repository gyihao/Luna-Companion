// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

const unit = (x: number) => Math.max(0, Math.min(1, x))
const mix = (a: number, b: number, k: number) => a * (1 - k) + b * k
function ease(from: number, to: number, t: number) {
  const k = unit((t - from) / (to - from))
  return k * k * (3 - 2 * k)
}

// Apply to Reading's current frame only. Neither its blink clock nor its
// stored expression is changed, so interruptions need no follow-up action.
export function applyPatExpression(p: Pose, t: number, speech: number): void {
  if (!(t > 0 && t < 2.6) || p.facePatch) return
  const talk = Number.isFinite(speech) ? unit(speech) : 0
  // Eyes lead the smile. Return to the original line under the closed lids.
  const look = ease(0, .32, t) * (1 - ease(2.09, 2.34, t))
  const smile = ease(.06, .48, t) * (1 - ease(2.31, 2.6, t))
  // Start closing just before the arm returns. If a natural blink is already
  // in progress, the lid's curve still travels smoothly into the smile.
  const crescent = ease(1.88, 2.025, t) * (1 - ease(2.30, 2.48, t))
  p.gazeX = mix(p.gazeX, -.76, look)
  p.gazeY = mix(p.gazeY, .78, look)
  p.reading = mix(p.reading ?? 0, .88, look)
  p.page = mix(p.page ?? 0, .75, look)
  p.drowsiness = mix(p.drowsiness ?? 0, .033, look)
  p.brow = mix(p.brow, .385, smile)
  p.blush = mix(p.blush, .23, smile)
  p.smile = mix(p.smile, .98, smile)
  if (crescent > 0) {
    p.eyeAccent = 'laugh'
    p.blink = Math.max(p.blink, crescent)
  }

  // ASAHI-20 A -> B follows an existing syllable. Fade the lip centre
  // correction out early so the opening never shows a pale spot.
  p.mouth = mix(p.mouth, .248 * talk, smile)
  p.mouthShape = mix(p.mouthShape ?? 0, 0, smile)
  p.features = {
    iris: 1, open: 2.8 * look, slant: -1.8 * look,
    width: mix(1, mix(.68, .79, talk), smile), depth: mix(1, .96, smile),
    curl: 1.72 * smile, pout: 0, tint: .32 * smile,
    browStyle: 'default', cheekStyle: 'softWash',
  }
  p.patSmile = { lidWeight: look, lipSoftness: smile * (1 - ease(0, .34, talk)) }
  if (crescent > 0) p.patSmile.crescent = ease(1.88, 1.98, t) * (1 - ease(2.36, 2.48, t))
}
