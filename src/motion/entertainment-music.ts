// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

export const musicDuration = { M02: 3.6, M03: 3.7, note: 1.85 } as const

function ease(t: number, start: number, end: number) {
  const u = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return u * u * (3 - 2 * u)
}

// The two paintings meet while the eyes are closed. The offset is in
// artwork pixels. Apply once to the pose, never to the desktop window.
export function musicCut(p: Pose, seconds: number, spring: boolean) {
  const t = seconds
  const switched = t >= .12
  if (t < 0 || t >= .42) return { switched, offsetY: 0 }
  p.blink = Math.max(p.blink, ease(t, .012, .096) - ease(t, .15, .28))
  const offsetY = spring
    ? 8 * ease(t, 0, .085) - 18 * ease(t, .085, .189)
      + 12 * ease(t, .189, .325) - 2 * ease(t, .325, .42)
    : 0
  return { switched, offsetY }
}

// M02 has a complete hand, sleeve and earcup on the same painting.
// The ordinary music portrait stays in place throughout M03.
export function applyMusic(p: Pose, id: 'M02' | 'M03', t: number) {
  if (t < 0 || t >= musicDuration[id] || p.holding) return
  const arc = (a: number, b: number, c: number, d: number) => ease(t, a, b) - ease(t, c, d)
  if (id === 'M03') {
    const rest = arc(.07, .96, 2.67, 3.7)
    const lid = arc(.35, .63, 2.53, 2.94)
    if (lid > 0) p.lidArt = 'still'
    p.blink = Math.max(p.blink, lid)
    p.gazeY += .34 * rest
    p.tilt += (.69 + .10 * Math.sin(t * 2.4)) * rest
    p.nod += (.68 + .24 * Math.sin(t * 3.5 - 1)) * rest
    p.smile += .78 * arc(.29, 1.2, 2.82, 3.68)
    p.balance = (p.balance ?? 0) + .55 * rest
    p.state = '闭目欣赏'
    return
  }
  const entry = musicCut(p, t, true)
  const exit = musicCut(p, t - (musicDuration.M02 - .48), false)
  const lean = arc(.06, .78, 2.84, 3.6)
  p.gazeX += .31 * lean
  p.nod += .45 * lean
  p.tilt += .63 * arc(.21, 1.05, 2.56, 3.42)
  p.balance = (p.balance ?? 0) + .46 * lean
  p.smile += .56 * arc(.3, 1, 2.68, 3.5)
  p.state = '轻扶耳罩'
  return { touching: entry.switched && !exit.switched, offsetY: entry.offsetY }
}

// FX-M01 stays outside the character's hit mask. Each pair belongs to one
// beat, with the smaller note following a little later.
export function paintNotes(c: CanvasRenderingContext2D, t: number) {
  for (const i of [0, 1]) {
    const u = (t - i * .38) / (musicDuration.note - .38)
    if (u < 0 || u >= 1) continue
    c.save()
    c.globalAlpha *= .94 * (ease(u, 0, .2) - ease(u, .57, 1))
    c.translate(286 - 28 * i + 13 * Math.sin(u * 4), 244 - 120 * u + 36 * i)
    c.rotate(.18 * Math.cos(u * 3) + .12)
    if (i) c.scale(.72, .72)
    c.fillStyle = i ? '#ffdda2' : '#ffbaca'
    c.lineWidth = 3
    c.strokeStyle = '#784057'
    c.shadowColor = '#fff0ce99'
    c.shadowBlur = 5
    c.beginPath()
    c.moveTo(5, 0)
    c.bezierCurveTo(6, 10, -16, 14, -14, 3)
    c.bezierCurveTo(-14, -2, -5, -7, 0, -5)
    c.lineTo(0, -32)
    c.bezierCurveTo(8, -31, 22, -21, 13, -10)
    c.bezierCurveTo(12, -16, 10, -19, 5, -20)
    c.closePath()
    c.stroke()
    c.fill()
    c.restore()
  }
}
