// SPDX-License-Identifier: MPL-2.0
import type { StandingLayer } from './portrait'
import { createHalfCanvas } from './webgl'

export interface MusicSheet { M01: string; M02: string; draw?: string }
export interface MusicPlate { image: HTMLCanvasElement; alpha: Uint8Array }
export interface MusicArt {
  M01: MusicPlate
  M02: MusicPlate
  draw?: HTMLImageElement
}
const width = 1086, height = 1448
export const musicHeadHeight = 410

function canvas(h: number) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = h
  return c.getContext('2d')!
}

function plate(c: CanvasRenderingContext2D): MusicPlate {
  const data = c.getImageData(0, 0, width, c.canvas.height).data
  const alpha = new Uint8Array(data.length / 4)
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]
  return { image: c.canvas, alpha }
}

export async function loadMusicArt(sheet: MusicSheet): Promise<MusicArt> {
  async function decode(src: string) {
    const image = new Image()
    image.src = src
    await image.decode()
    if (image.naturalWidth !== width || image.naturalHeight !== height)
      throw Error('耳机原画尺寸不符')
    return image
  }
  async function read(src: string, h: number) {
    const image = await decode(src)
    const c = canvas(h)
    c.drawImage(image, 0, 0)
    return plate(c)
  }
  const [M01, M02, draw] = await Promise.all([
    read(sheet.M01, musicHeadHeight), read(sheet.M02, height), sheet.draw && decode(sheet.draw),
  ])
  return { M01, M02, draw: draw || undefined }
}

// The bows extend beyond the new silhouette, so transparent texels must
// replace old ones. Keep the body, live eye layer and any foreground hands.
export function replaceHead(c: CanvasRenderingContext2D, head: HTMLImageElement | HTMLCanvasElement, drop = 0) {
  c.clearRect(0, drop, width, musicHeadHeight)
  c.drawImage(head, 0, 0, width, musicHeadHeight, 0, drop, width, musicHeadHeight)
}

export function wearingPlate(source: HTMLImageElement, art: MusicArt) {
  const c = canvas(height)
  c.drawImage(source, 0, 0)
  replaceHead(c, art.M01.image)
  return c.canvas
}

// M02 is drawn on the bare body with the existing "draw" arm. Continue
// that sleeve over the empty lap instead of cutting it at the seated waist.
const seats = new WeakMap<StandingLayer, StandingLayer>()
export function listeningSeat(seat: StandingLayer, draw: HTMLImageElement) {
  const found = seats.get(seat)
  if (found) return found
  const h = seat.height - seat.cutY
  const c = canvas(h)
  c.drawImage(seat.book!.image, 0, 0)
  c.drawImage(draw, 0, (seat.drop ?? 0) - seat.cutY)
  const result = { ...seat, ...plate(c), book: undefined, compact: createHalfCanvas(c.canvas, width, h) }
  seats.set(seat, result)
  return result
}
