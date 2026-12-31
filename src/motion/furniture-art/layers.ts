// SPDX-License-Identifier: MPL-2.0
import { loadTea, type TeaSheet } from '../tea'
import { inkTexture } from './detail'
export type PoseKey = 'arrival' | 'chair' | 'read' | 'write' | 'tea'
export type Pen = CanvasRenderingContext2D
export type Tile = { image: HTMLImageElement | HTMLCanvasElement; x: number; y: number }
type Layer = PoseKey | `${Exclude<PoseKey, 'tea'>}-${'head' | 'chest'}` | 'petals' | 'palm' | 'pen' | 'raised'
export type Plates = Record<Layer, Tile>
type LayerInfo = { src: string; x: number; y: number; width: number; height: number }
type Registration = Record<PoseKey, { x: number; crown: number; seat: number; sole: number }>
export interface FurnitureSheet {
  registration: Registration
  layers: Record<Layer, LayerInfo>
  eyes: Record<'read' | 'write', LayerInfo>
  tea: TeaSheet
  idle: string
  bare: string
  expressions: { gentle: string; still: string; clean: string }
}

async function decode(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

export async function loadArt(sheet: FurnitureSheet) {
  const readLayers = async <K extends string>(layers: Record<K, LayerInfo>, scale: number) => {
    const plates = {} as Record<K, Tile>
    await Promise.all((Object.keys(layers) as K[]).map(async id => {
      const item = layers[id]
      const image = await decode(item.src)
      if (image.naturalWidth !== item.width || image.naturalHeight !== item.height)
        throw Error('生活姿势图层尺寸不符 ' + id)
      plates[id] = { image: id === 'petals' ? image : inkTexture(image, scale), x: item.x, y: item.y }
    }))
    return plates
  }
  const { still, gentle, clean } = sheet.expressions
  const [plates, eyes, teaSet, face, torso, stillLid, warmLid, skin] = await Promise.all([
    readLayers(sheet.layers, 1), readLayers(sheet.eyes, 3), loadTea(sheet.tea), decode(sheet.idle), decode(sheet.bare),
    decode(still), decode(gentle), decode(clean),
  ])
  return { plates, eyes, teaSet, face, torso, lids: { still: stillLid, gentle: warmLid, clean: skin } }
}

export type Art = Awaited<ReturnType<typeof loadArt>>

export function canvas(width: number, height: number) {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  return el.getContext('2d')!
}

export function drawTile(ctx: Pen, tile: Tile, dx = 0, dy = 0) {
  ctx.drawImage(tile.image, tile.x + dx, tile.y + dy)
}

export function pivot(ctx: Pen, x: number, y: number, dx: number, dy: number, radians: number) {
  ctx.translate(x + dx, y + dy)
  ctx.rotate(radians)
  ctx.translate(-x, -y)
}

// A fixed lower plate keeps chair legs, shoes, skirt hem and desk level.
// Coordinates above the cushion have the same scale on both axes.
export function makeStage(plates: Plates, register: Registration) {
  // Keep just the current scene. Five full-size backdrops would cost
  // almost 50 MB at 200%, even when the other seats aren't visible.
  let background: { key: PoseKey; image: HTMLCanvasElement } | undefined
  return (ctx: Pen, key: PoseKey) => {
    const surface = ctx.canvas
    const { x, crown, seat, sole } = register[key]
    const standing = key === 'arrival'
    const scale = standing ? .69 : 450 / (seat - crown)
    const sy = surface.height / 810
    const baseline = standing ? 794 : Math.round(595 * sy) / sy
    if (background?.key !== key || background.image.width !== surface.width || background.image.height !== surface.height) {
      const base = canvas(surface.width, surface.height)
      base.scale(surface.width / 544, sy)
      base.imageSmoothingQuality = 'high'
      const tile = plates[key]
      const { image } = tile
      const top = standing ? image.height : seat - tile.y
      const left = 272 + (tile.x - x) * scale
      const width = image.width * scale
      base.drawImage(image, 0, 0, image.width, top,
        left, baseline - (seat - tile.y) * scale, width, top * scale)
      if (!standing) {
        const height = image.height - top
        base.drawImage(image, 0, top, image.width, height,
          left, baseline, width, height * 199 / (sole - seat))
      }
      background = { key, image: base.canvas }
    }
    ctx.drawImage(background.image, 0, 0)
    ctx.scale(surface.width / 544, sy)
    ctx.translate(272, baseline)
    ctx.scale(scale, scale)
    ctx.translate(-x, -seat)
  }
}
