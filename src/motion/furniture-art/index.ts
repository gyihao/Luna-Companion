// SPDX-License-Identifier: MPL-2.0
import { diary } from './diary'
import { facePainter } from './eyes'
import { readingPainter } from './reading-eyes'
import { paintChair } from './chair'
import { canvas, drawTile, loadArt, makeStage, pivot, type FurnitureSheet, type Pen, type Tile } from './layers'
import { ease, gesture, hold, type Scene } from './motion'
import { teaPainter } from './teatime'
import type { SeatResponse } from '../furniture'

type ExtendedResponse = SeatResponse & {
  blush?: number; gazeX?: number; gazeY?: number; brow?: number; mouth?: number; drowsiness?: number; lidArt?: 'gentle' | 'still'
}

const neck = { arrival: [356, 231], chair: [316, 355], read: [334, 351], write: [346, 304] }
const petals = [[185, 77, 13], [151, 146, 10], [536, 178, 13], [176, 263, 13],
  [123, 350, 13], [563, 361, 14], [575, 591, 15]]

function blossom(ctx: Pen, tile: Tile, seconds: number) {
  petals.forEach(([x, y, radius], i) => {
    const u = (seconds - .052 * i) / (2.54 + .11 * i)
    if (u <= 0 || u >= 1) return
    const side = x < 350 ? -1 : 1
    const size = 2 * radius + 1
    ctx.save()
    ctx.translate(272 + (x - 353) * .65 + side * (u - .34) * 96 + Math.sin(5.64 * u + i) * 9,
      y * .66 - 69 + 80 * u + 186 * u * u + 8 * Math.sin(6.9 * u + i))
    ctx.rotate(i * .45 + side * u * 3.08)
    ctx.globalAlpha *= .91 * hold(u, 0, .16, .54, 1)
    ctx.scale(.8, .84 * Math.abs(Math.cos(4 * u + i)) + .14)
    ctx.drawImage(tile.image, x - radius - tile.x, y - radius - tile.y,
      size, size, -size / 2, -size / 2, size, size)
    ctx.restore()
  })
}

export async function loadFurniture(sheet: FurnitureSheet): Promise<{
  draw(ctx: CanvasRenderingContext2D, kind: Scene, seconds: number, response?: SeatResponse): void
}> {
  const art = await loadArt(sheet)
  const { plates } = art
  const place = makeStage(plates, sheet.registration)
  const eyes = facePainter(art)
  const reading = readingPainter(art)
  const tea = teaPainter(art)
  let entry: Pen | undefined

  function paint(ctx: Pen, kind: Scene, t: number, response?: ExtendedResponse) {
    const key = kind === 'near' || kind === 'gentle' ? 'chair' : kind
    ctx.imageSmoothingQuality = 'high'
    place(ctx, key)
    if (key === 'tea') return tea(ctx, t, response)
    const m = gesture(kind, t)
    if (response) {
      m.close = Math.max(m.close, response.blink)
      if (kind !== 'arrival') {
        m.dy += 7 * response.nod
        m.angle += .035 * response.tilt
        m.flush += .15 * Math.max(0, response.smile) + .22 * Math.max(0, response.blush ?? 0)
        if (response.gazeX) m.gx += response.gazeX * 1.4
        if (response.gazeY) m.gy += response.gazeY * 1.1
        if (response.smile > .4 || response.lidArt === 'gentle') m.smile = true
      }
    }
    const [x, y] = neck[key]
    if (key === 'chair') paintChair(ctx, plates, kind, t, m)
    else drawTile(ctx, plates[`${key}-chest`], key === 'write' ? m.chestDx : .2 * m.dx, m.breath)
    ctx.save()
    pivot(ctx, x, y, m.dx, m.dy, m.angle)
    if (key === 'write' || key === 'read') reading(ctx, key, m)
    else {
      drawTile(ctx, plates[`${key}-head`])
      eyes(ctx, key, m, response)
    }
    ctx.restore()
    if (key === 'write') diary(ctx, plates, t)
  }

  return {
    draw(ctx, kind, seconds, response) {
      const t = Math.max(0, seconds)
      const { width, height } = ctx.canvas
      ctx.save()
      if (kind === 'arrival' && t < .53) {
        // Fade the complete figure once. A per-layer fade shows the neck seams.
        if (!entry || entry.canvas.width !== width || entry.canvas.height !== height) entry = canvas(width, height)
        entry.clearRect(0, 0, width, height)
        entry.save()
        paint(entry, kind, t, response)
        entry.restore()
        ctx.globalAlpha *= ease(t, .10, .53)
        ctx.drawImage(entry.canvas, 0, 0)
      } else {
        entry = undefined
        paint(ctx, kind, t, response)
      }
      ctx.restore()
      if (kind === 'arrival' && t < 3.8) {
        ctx.save()
        ctx.scale(width / 544, height / 810)
        blossom(ctx, plates.petals, t)
        ctx.restore()
      }
    },
  }
}
