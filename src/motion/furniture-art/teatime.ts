// SPDX-License-Identifier: MPL-2.0
import { Face } from '../face'
import type { SeatResponse } from '../furniture'
import { paintTea, teaDuration, teaLift, teaPose } from '../tea'
import { canvas, pivot, type Art, type Pen } from './layers'

type TeaResponse = SeatResponse & {
  blush?: number; gazeX?: number; gazeY?: number; brow?: number; mouth?: number; drowsiness?: number; lidArt?: 'gentle' | 'still'
}

function band(source: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const dst = canvas(w, h)
  dst.drawImage(source, -x, -y)
  const fade = dst.createLinearGradient(0, h - 60, 0, h)
  fade.addColorStop(0, 'black')
  fade.addColorStop(1, 'transparent')
  dst.globalCompositeOperation = 'destination-in'
  dst.fillStyle = fade
  dst.fillRect(0, 0, w, h)
  return dst.canvas
}

export function teaPainter(art: Art) {
  const face = new Face(art.face, art.lids)
  const head = band(art.torso, 131, 0, 852, 448)
  const body = band(art.torso, 196, 230, 709, 735)
  return (ctx: Pen, seconds: number, response?: TeaResponse) => {
    const t = Math.max(0, Math.min(teaDuration, seconds - .6))
    const pose = teaPose(t)
    // After lowering the cup, wait for the configured tea interval.
    // Move the supported arms with the shoulders until the next lift.
    if (seconds > 7) pose.breath = .54 * Math.sin((seconds - 7) * 1.48)
    if (response) {
      pose.blink = Math.max(pose.blink, response.blink)
      pose.nod += response.nod
      pose.tilt += response.tilt
      pose.smile = Math.max(pose.smile, response.smile)
      if (response.blush) pose.blush = Math.max(pose.blush, response.blush)
      if (response.gazeX) pose.gazeX += response.gazeX
      if (response.gazeY) pose.gazeY += response.gazeY
      if (response.brow) pose.brow += response.brow
      if (response.mouth) pose.mouth = Math.max(pose.mouth, response.mouth)
      if (response.drowsiness) pose.drowsiness = Math.max(pose.drowsiness ?? 0, response.drowsiness)
      if (response.lidArt) pose.lidArt = response.lidArt
    }
    const lift = teaLift(t)
    const dx = -2.42 * lift, dy = -2.1 * lift - .9 * pose.breath
    const hx = .48 * dx + pose.gazeX * 1.6, hy = 7.1 * pose.nod - .8 * pose.breath
    const angle = pose.tilt * .046
    ctx.translate(-43, 109)
    ctx.scale(.546, .546)
    ctx.save()
    ctx.beginPath()
    ctx.rect(227, 248, 678, 726)
    ctx.clip()
    ctx.drawImage(body, 196 + dx, 230 + dy)
    ctx.restore()
    ctx.save()
    pivot(ctx, 560, 382, hx, hy, angle)
    ctx.drawImage(head, 131, 0)
    face.paint(pose)
    ctx.beginPath()
    ctx.rect(415, 200, 298, 113)
    ctx.clip()
    ctx.drawImage(face.canvas, 415, 182, 298, 177)
    ctx.restore()

    // The rim belongs to the head frame during the sip. The shoulders
    // supply the remaining anchors, including both arms and the saucer.
    const c = Math.cos(angle), s = Math.sin(angle)
    paintTea(ctx, art.teaSet, t, (x, y) => y < 400 ? [
      560 + hx + (x - 560) * c - (y - 382) * s,
      382 + hy + (x - 560) * s + (y - 382) * c,
    ] : [x + dx, y + dy])
  }
}
