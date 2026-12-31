// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

export interface WatchPose {
  scene: 'video' | 'game'
  /** Inward direction in drawing coordinates. Keep the artwork unmirrored. */
  inward: -1 | 1
  seated: boolean
  /** Elapsed seconds since taking this pose, and external release weight. */
  seconds: number
  weight?: number
  /** Elapsed seconds of one separately scheduled look back at Asahi. */
  glance?: number
}

const ease = (a: number, b: number, t: number) => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

export const watchGlanceDuration = 1.9

// V01 shares the standing clasp and the two original seated lap paintings.
// Apply to a fresh idle frame. Keep its own blink clock, breath and speech.
export function applyWatch(p: Pose, frame: WatchPose) {
  const { scene, inward, seconds: t, weight = 1, seated, glance = -1 } = frame
  if (t <= 0 || weight <= 0 || p.holding) return
  const game = scene === 'game'
  const eyes = weight * ease(0, .26, t)
  const head = weight * ease(.08, .72, t)
  const body = weight * ease(.17, 1.03, t)
  const look = ease(0, .19, glance) - ease(1.02, 1.25, glance)
  const turn = ease(.08, .54, glance) - ease(1.14, 1.68, glance)
  const smile = ease(.24, .66, glance) - ease(1.29, watchGlanceDuration, glance)
  const drift = Math.sin(.87 * t) * .06 + Math.sin(1.42 * t) * .04

  // Both pupils move equally. The original eyes already look a little
  // toward picture right, so the neutral offset is shared by both sides.
  const aim = (inward * ((game ? 1.34 : 1.19) + drift) - .17) * (1 - look)
  p.gazeX += (aim - p.gazeX) * eyes
  p.gazeY += ((game ? -.23 : -.05) + drift - .08 * look - p.gazeY) * eyes
  p.tilt += (inward * ((game ? .17 : .73) + drift - .48 * turn) - p.tilt) * head
  p.nod += ((game ? 1.06 : .68) - .75 * turn + .08 * p.breath - p.nod) * head
  // Seated plates pivot at the waist and use a smaller balance gain.
  const lean = (seated ? 6.24 : 2.41) * (game ? 1.18 : 1) * (1 - .33 * turn)
  const shift = p.balance ?? 0
  p.balance = shift + (inward * lean - .74 * shift) * body

  // V02. Keep the relaxed upper lid and a hint of amusement for video.
  // In a game the eyes are alert, with the mouth at rest until a glance.
  const softness = p.drowsiness ?? 0
  p.drowsiness = softness + ((game ? .035 : .24) + .06 * smile - softness) * head
  p.brow += ((game ? -.35 : .17) + .33 * smile - p.brow) * head
  p.smile += ((game ? -.24 : .68) + (game ? .99 : .18) * smile - p.smile) * head
  p.blush += ((game ? 0 : .09) + .10 * smile - p.blush) * head
  p.state = look > .5 ? '回望朝日' : game ? '专注旁观' : '一同观赏'
}
