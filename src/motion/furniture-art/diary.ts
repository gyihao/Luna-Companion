// SPDX-License-Identifier: MPL-2.0
import { drawTile, pivot, type Pen, type Plates } from './layers'
import { ease, hold } from './motion'

const { sin, cos, PI } = Math

// A leaf turns around the book's sewn fold. Integrate the angle along
// the arc, so that the outer edge trails the fingers slightly.
function sheetPoint(width: number, depth: number, phase: number): [number, number] {
  let x = 294 - 19 * depth, y = 541 + 30 * depth
  const strip = (114 - 3 * depth) * width / 18
  const base = PI * phase, curl = sin(base)
  for (let index = 0; index < 18; index++) {
    const u = width * (index + .5) / 18
    const angle = base + curl * (.87 * (.43 - u) + .18 * (1 - depth))
    x += strip * cos(angle)
    y -= .87 * strip * sin(angle)
  }
  return [x, y - 5.8 * sin(PI * width) - width * (5 - 2 * depth)]
}

function leaf(ctx: Pen, phase: number) {
  if (phase <= 0 || phase >= 1) return
  const line = (depth: number, from: number, to: number, first = true) => {
    for (let i = 0; i <= 16; i++) {
      const point = sheetPoint(from + (to - from) * i / 16, depth, phase)
      if (first && !i) ctx.moveTo(...point)
      else ctx.lineTo(...point)
    }
  }
  ctx.save()
  ctx.globalAlpha *= hold(phase, 0, .08, .91, 1)
  ctx.save()
  ctx.clip(new Path2D('M168 568 L190 536 Q245 531 294 541 Q352 529 409 536 L390 570 Q304 561 275 572Z'))
  const shadow = ctx.createLinearGradient(184, 0, 397, 0)
  shadow.addColorStop(0, '#79504a00')
  shadow.addColorStop(.48 + cos(PI * phase) * .39, '#79504a52')
  shadow.addColorStop(1, '#79504a00')
  ctx.fillStyle = shadow
  ctx.fillRect(156, 520, 260, 60)
  ctx.restore()
  ctx.beginPath()
  line(0, 0, 1)
  line(1, 1, 0, false)
  ctx.closePath()
  const tint = ctx.createLinearGradient(286, 554, ...sheetPoint(1, .42, phase))
  tint.addColorStop(0, '#c8afa0')
  tint.addColorStop(.18, '#e7d7ca')
  tint.addColorStop(.54, phase < .5 ? '#fffbef' : '#f5ebde')
  tint.addColorStop(1, '#fffaf1')
  ctx.fillStyle = tint
  ctx.fill()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 1.35
  ctx.strokeStyle = '#926058'
  ctx.stroke()
  ctx.clip()
  ctx.lineWidth = .8
  ctx.strokeStyle = '#ac887671'
  for (let row = 0; row < 8; row++) {
    ctx.beginPath()
    line(.12 + row * .106, .13, row === 7 ? .54 : .88 - .09 * Math.abs(sin(row * 4.1)))
    ctx.stroke()
  }
  ctx.restore()
}

export function diary(ctx: Pen, art: Plates, t: number) {
  const phase = ease(t, 6.71, 8.11)
  leaf(ctx, phase)
  const stroke = hold(t, .29, .43, 2.48, 2.62)
  const pulse = t * 20 + .63 * sin(5.46 * t)
  const lifted = hold(t, 2.7, 3.02, 9.65, 10.17)
  const clear = hold(t, 6.22, 6.77, 8.26, 8.93)
  const dx = -5 + 7.7 * hold(t, .29, 2.62, 9, 9.68) + .91 * stroke * sin(pulse) + .8 * clear
  const dy = stroke * (1.01 * cos(1.1 * pulse) + .42 * sin(1.4 * pulse)) - 4.9 * lifted - 29.3 * clear
  // The nib and cuff form one layer, always above the moving paper.
  ctx.save()
  ctx.globalAlpha *= .23 - .17 * clear
  ctx.fillStyle = '#8b5b60'
  ctx.beginPath()
  ctx.ellipse(214 + dx, 548 + .12 * dy, 24 + 6 * clear, 3.5 + 2 * clear, -.047, 0, 2 * PI)
  ctx.fill()
  ctx.restore()
  ctx.save()
  pivot(ctx, 242, 556, dx, dy, .014 * stroke * sin(pulse - .6) - .03 * lifted - .125 * clear)
  drawTile(ctx, art.pen)
  ctx.restore()

  // The other fingertip at (318, 555) remains on one material point of
  // the paper until release. Solve the rotation about its wrist (431, 540).
  const [x, y] = sheetPoint(.327, .683, phase)
  const contact = hold(t, 6.49, 6.69, 7.09, 7.27)
  const grip = hold(t, 6.49, 6.79, 7.11, 7.66)
  const release = hold(t, 7.03, 7.34, 7.92, 8.34)
  const arc = hold(t, 6.70, 7.09, 7.3, 7.83)
  const wy = -2.7 * arc + .4 * grip
  const target = Math.atan2(15, 113) - Math.asin((y - 540 - wy) / Math.hypot(113, 15))
  const angle = target * contact + (.166 * arc + .033 * release) * (1 - contact)
  const wx = (x - 431 + 113 * cos(angle) + 15 * sin(angle)) * contact
    + (-6.5 * grip + 1.3 * release) * (1 - contact)
  ctx.save()
  pivot(ctx, 431, 540, wx, wy, angle)
  drawTile(ctx, art.palm)
  ctx.restore()
}
