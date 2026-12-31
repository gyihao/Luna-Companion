// SPDX-License-Identifier: MPL-2.0
import { Face } from '../face'
import { canvas, drawTile, type Art, type Pen } from './layers'
import { ease, type Gesture } from './motion'

const registration = {
  arrival: [358, 153, .522, -.013], chair: [317, 294, .525, -.012],
}

export function facePainter(art: Art) {
  const painter = new Face(art.face, art.lids)
  const stamp = canvas(596, 354)
  const mask = canvas(596, 354)
  const seatIris = new Path2D('M263 291 Q277 282 296 291 L294 306 Q281 313 270 306 Z M334 289 Q351 280 366 287 L363 304 Q350 312 337 302 Z')
  for (const [x, y] of [[158, 167], [438, 158]]) {
    mask.save()
    mask.translate(x, y)
    mask.scale(1.55, 1)
    const fade = mask.createRadialGradient(0, 0, 54, 0, 0, 86)
    fade.addColorStop(0, 'black')
    fade.addColorStop(1, 'transparent')
    mask.fillStyle = fade
    mask.fillRect(-88, -88, 176, 176)
    mask.restore()
  }
  return (ctx: Pen, key: keyof typeof registration, m: Gesture, expr?: {
    smile?: number; blush?: number; brow?: number; mouth?: number; drowsiness?: number; lidArt?: 'gentle' | 'still'
  }) => {
    const seat = key === 'chair'
    if (seat) {
      ctx.save()
      ctx.clip(seatIris)
      drawTile(ctx, art.plates['chair-head'], m.gx, m.gy)
      ctx.restore()
      if (m.flush) for (const left of [277, 359]) {
        ctx.save()
        ctx.translate(left, 311)
        ctx.scale(1, .52)
        const blush = ctx.createRadialGradient(0, 0, 1, 0, 0, 16)
        blush.addColorStop(0, '#de777e')
        blush.addColorStop(1, '#de777e00')
        ctx.globalAlpha *= Math.min(1, m.flush)
        ctx.fillStyle = blush
        ctx.fillRect(-17, -17, 34, 34)
        ctx.restore()
      }
    }
    const exprStrength = expr ? Math.max(
      Math.abs(expr.smile ?? 0), expr.blush ?? 0, Math.abs(expr.brow ?? 0), expr.mouth ?? 0, expr.drowsiness ?? 0,
    ) : 0
    if (seat && m.close <= .02 && exprStrength <= .01) return
    painter.paint({
      blink: m.close, gazeX: seat ? 0 : m.gx, gazeY: seat ? 0 : m.gy,
      lidArt: expr?.lidArt ?? (seat || m.close > .94 ? m.smile ? 'gentle' : 'still' : undefined),
      reading: 0, page: 0, drowsiness: expr?.drowsiness ?? 0,
      state: '', speech: '', mouth: expr?.mouth ?? 0, smile: expr?.smile ?? 0,
      blush: expr?.blush ?? 0, nod: 0, tilt: 0, breath: 0, brow: expr?.brow ?? 0,
    })
    stamp.globalCompositeOperation = 'copy'
    stamp.drawImage(art.face, 415, 182, 298, 177, 0, 0, 596, 354)
    stamp.globalCompositeOperation = 'source-over'
    stamp.drawImage(painter.canvas, 0, 0)
    stamp.globalCompositeOperation = 'destination-in'
    stamp.drawImage(mask.canvas, 0, 0)
    const [x, y, scale, angle] = registration[key]
    ctx.save()
    if (seat) ctx.globalAlpha *= Math.max(ease(m.close, .02, .37), Math.min(1, exprStrength))
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.scale(scale, scale)
    ctx.drawImage(stamp.canvas, -149, -82, 298, 177)
    ctx.restore()
  }
}
