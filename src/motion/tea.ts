// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

const names = ['upper', 'saucer', 'forearm', 'grip', 'cup', 'sip'] as const
type Layer = typeof names[number]
type Bounds = { x: number; y: number; width: number; height: number }
export type TeaSheet = Record<Layer, Bounds & { src: string }>
export type TeaLayers = Record<Layer, Bounds & { image: HTMLImageElement }>

export async function loadTea(sheet: TeaSheet): Promise<TeaLayers> {
  const layers = {} as TeaLayers
  await Promise.all(names.map(async key => {
    const tile = sheet[key]
    const image = new Image()
    image.src = tile.src
    await image.decode()
    if (image.naturalWidth !== tile.width || image.naturalHeight !== tile.height)
      throw Error('红茶图层尺寸不符 ' + key)
    layers[key] = { ...tile, image }
  }))
  return layers
}

export const teaDuration = 5.4
function ease(a: number, b: number, t: number) {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

// The glance leads the chin. Keep the head upright through the small
// backward turn of the cup, then let the smile outlast the return glance.
export function teaPose(seconds: number): Pose {
  const t = Math.max(0, seconds)
  const down = ease(.04, .52, t) - ease(3.32, 3.92, t)
  const bow = ease(.19, .83, t) - ease(3.41, 4.08, t)
  const sip = ease(1.54, 2.1, t) - ease(3.18, 3.8, t)
  const smile = ease(3.38, 4.16, t) - ease(4.9, teaDuration, t)
  // Mark the sip before the stage blends any inherited entry blink.
  const blink = ease(1.72, 2.04, t) - ease(3.18, 3.59, t)
  return {
    gazeX: -.08 * down, gazeY: .92 * down,
    nod: .43 * bow + .24 * sip - .19 * tip(t) - .12 * smile,
    tilt: -.12 * bow + .05 * sip + .16 * smile,
    blink, lidArt: blink > 0 ? 'still' : undefined,
    drowsiness: .27 * down + .14 * smile, smile: .1 + .43 * smile, blush: .08 * sip + .16 * smile,
    brow: .08 * down, mouth: 0, breath: .68 * Math.sin(t * 2 * Math.PI / teaDuration), speech: '',
    state: t < .8 ? '垂眸看茶' : t < 1.72 ? '端起红茶' : t < 3.59 ? '轻抿红茶' : t < 4.27 ? '回味浅笑' : '放回茶碟',
  }
}

// The stage uses this weight for the shoulders. They move before the
// elbow on the lift and settle after the porcelain touches down.
export function teaLift(t: number) {
  return ease(.45, 1.61, t) - .58 * ease(3.44, 4.37, t) - .42 * ease(4.81, 5.38, t)
}

function reach(t: number) {
  return .82 * ease(.8, 1.91, t) + .18 * ease(1.29, 2.12, t)
    - .66 * ease(3.13, 4.24, t) - .34 * ease(4.13, 4.97, t)
}

function tip(t: number) {
  return ease(1.74, 2.53, t) - ease(3.26, 3.86, t)
}

type Joint = (x: number, y: number) => [number, number]
type Context = CanvasRenderingContext2D

// T01 shows either the tea inside the cup or the underside of its foot.
// Narrow the rim to a line between the two views. The painted flowers
// travel with the front of the bowl, without a double image.
function porcelain(ctx: Context, { cup, sip }: TeaLayers, angle: number) {
  const mix = ease(.425, .575, angle)
  if (mix === 0 || mix === 1) {
    const bowl = mix === 0 ? cup : sip
    chinaView(ctx, bowl, bowl === cup, angle)
    return
  }
  // Dissolve just the registered side view, before the foot opens out.
  const pen = sideView ??= document.createElement('canvas').getContext('2d')!
  if (pen.canvas.width !== cup.width || pen.canvas.height !== sip.height) {
    pen.canvas.width = cup.width
    pen.canvas.height = sip.height
  }
  pen.resetTransform()
  pen.clearRect(0, 0, cup.width, sip.height)
  pen.globalCompositeOperation = 'source-over'
  pen.translate(-cup.x, -sip.y)
  pen.globalAlpha = 1 - mix
  chinaView(pen, cup, true, angle)
  pen.globalCompositeOperation = 'lighter'
  pen.globalAlpha = mix
  chinaView(pen, sip, false, angle)
  ctx.drawImage(pen.canvas, cup.x, sip.y)
}
let sideView: Context | undefined
function chinaView(ctx: Context, bowl: TeaLayers['cup'], open: boolean, angle: number) {
  const { image, x, y, width, height } = bowl
  const edge = Math.min(1, 2 * (open ? angle : 1 - angle))
  if (!edge) {
    ctx.drawImage(image, x, y)
    return
  }
  // The two drawings have different perspective. Match their blossom,
  // gold edge (just above the lip at y=342) and foot at the changeover.
  const rim = open ? 25 : 10
  const top = y + (338 - y) * edge * (2 - edge)
  const front = y + rim + (345 - y - rim) * edge
  const stem = open ? 74 : 70
  const foot = y + stem + (411 - y - stem) * edge
  const base = y + height + (422 - y - height) * edge
  // As the open bowl turns edge-on, its taper otherwise pulls both
  // handle mounts away from the grip. Keep the outer span of the rim.
  const inset = open ? 5 * edge : 0
  const span = width - 2 * inset
  ctx.drawImage(image, inset, 0, span, rim + 1, x, top, width, front - top + 1)
  ctx.drawImage(image, inset, rim, span, stem - rim + 1, x, front, width, foot - front + 1)
  ctx.drawImage(image, inset, stem, span, height - stem, x, foot, width, base - foot)
}

// The soft fold near the elbow rolls outward as the forearm comes forward.
// Preserve its rounded volume and shorten the straight cloth behind the cuff.
function forearm(ctx: Context, sleeve: TeaLayers['forearm'], t: number,
                 sx: number, sy: number, wx: number, wy: number) {
  const bend = ease(.66, 2.04, t) - .64 * ease(3.29, 4.37, t) - .36 * ease(4.26, 5.1, t)
  const low = 1 - bend
  const arc = Math.sin(Math.PI * bend)
  const rotation = .24 * low + .1 * arc
  const a = Math.cos(rotation), b = Math.sin(rotation)
  const x = sx - 23 + 8 * low - 14 * arc
  const y = sy + 14 + 109 * low
  const split = 650 - sleeve.y
  // The sleeve starts under the cuff at (410,492). Both pieces share
  // the line through (367,650), so the seam stays shut as the elbow turns.
  ctx.save()
  ctx.translate(x, y)
  ctx.save()
  ctx.transform(a, b, (x - wx + 43 * a) / 158, (y - wy + 43 * b) / 158, 0, 0)
  ctx.drawImage(sleeve.image, 0, 0, sleeve.width, split + 5,
    sleeve.x - 367, -split, sleeve.width, split + 5)
  ctx.restore()
  ctx.rotate(rotation)
  ctx.drawImage(sleeve.image, 0, split, sleeve.width, sleeve.height - split,
    sleeve.x - 367, 0, sleeve.width, sleeve.height - split - 36 * low)
  ctx.restore()
}

export function paintTea(ctx: Context, layers: TeaLayers, t: number, joint: Joint) {
  const [sx, sy] = joint(390, 636)
  const [px, py] = joint(730, 638)
  const [mx, my] = joint(566, 343)
  const { upper, saucer, grip } = layers
  ctx.drawImage(upper.image, upper.x + sx - 390, upper.y + sy - 636, upper.width, upper.height - 25 * teaLift(t))

  // The left hand lifts the saucer as the weight comes off it, then
  // yields a little under the returning cup. Pivot at the gathered sleeve.
  const support = .046 * (ease(.67, 1.59, t) - ease(2.63, 4.05, t))
    + .026 * (ease(4.12, 4.84, t) - ease(4.94, 5.21, t))
  ctx.save()
  ctx.translate(px, py)
  ctx.rotate(support)
  ctx.drawImage(saucer.image, saucer.x - 730, saucer.y - 638)
  ctx.restore()

  // At rest the cup's reference point (566,343) is at (560,583).
  // Carry the handle, cuff and bowl together from the saucer to the lip.
  const lift = reach(t)
  const arc = Math.sin(Math.PI * lift)
  const tilt = tip(t)
  const angle = support * (1 - lift) - .036 * arc + .059 * tilt
  const c = Math.cos(support), s = Math.sin(support)
  const x = (1 - lift) * (px - 170 * c + 55 * s) + lift * mx - (t < 3 ? 26 : 18) * arc
  const y = (1 - lift) * (py - 170 * s - 55 * c) + lift * my
  const wx = x - 156 * Math.cos(angle) - 149 * Math.sin(angle)
  const wy = y - 156 * Math.sin(angle) + 149 * Math.cos(angle)
  forearm(ctx, layers.forearm, t, sx, sy, wx, wy)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.translate(-566, -343)
  ctx.drawImage(grip.image, grip.x, grip.y)
  porcelain(ctx, layers, tilt)
  ctx.restore()
}
