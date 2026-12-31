// SPDX-License-Identifier: MPL-2.0
import { canvas, pivot, type Pen, type Plates } from './layers'
import type { Gesture } from './motion'
import { sway } from '../seat-sway'

const pickups = new WeakMap<Plates, HTMLCanvasElement>()
function shoulders(plates: Plates) {
  let result = pickups.get(plates)
  if (result) return result
  // The cropped chest ends across a button. Carry the surrounding locks
  // and upper sleeves as well. Feather in the hair and at the waist,
  // never over the ribbon, buttons or the outline of a shoulder.
  const ctx = canvas(303,279)
  const { image,x,y } = plates.chair
  ctx.drawImage(image, x-164, y-346)
  const chest = plates['chair-chest']
  ctx.drawImage(chest.image, chest.x-164, chest.y-346)
  ctx.globalCompositeOperation='destination-in'
  for (const [gradient,stops] of [
    [ctx.createLinearGradient(0,0,303,0), [0,.107,.895,1]],
    [ctx.createLinearGradient(0,0,0,279), [0,.06,.81,1]],
  ] as const) {
    stops.forEach((s,i)=>gradient.addColorStop(s, i===0||i===3 ? 'transparent' : 'black'))
    ctx.fillStyle = gradient
    ctx.fillRect(0,0,303,279)
  }
  result = ctx.canvas
  pickups.set(plates,result)
  return result
}

// Call after place(ctx,'chair'), in place of the chest. The following
// head and eyes use the same coordinate system until the caller restores.
export function paintChair(ctx: Pen, plates: Plates, kind: string, t: number, m: Gesture) {
  const s=sway(kind,t)
  pivot(ctx,314,850,s.dx,s.dy,s.angle)
  ctx.drawImage(shoulders(plates), 164+.2*m.dx, 346+m.breath)
}
