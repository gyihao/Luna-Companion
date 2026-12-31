// SPDX-License-Identifier: MPL-2.0
import { furnitureAction, moments, type FurnitureArt, type FurnitureSettings } from '../shared/furniture'
import type { LifeCue } from '../shared/life-cue'
import type { Zone } from './touch-zones'
import { lifeSeconds } from '../shared/life-intervals'

export type SeatResponse = {
  blink: number
  nod: number
  tilt: number
  smile: number
  blush?: number
  gazeX?: number
  gazeY?: number
  brow?: number
  mouth?: number
  drowsiness?: number
  lidArt?: 'gentle' | 'still'
}
type Artist = { draw(c: CanvasRenderingContext2D, kind: FurnitureArt, t: number, response?: SeatResponse): void }
export type FurnitureLoader = () => Promise<Artist>
export interface FurnitureFrame {
  settings: FurnitureSettings
  cue?: LifeCue
  teaSeconds?: number
  response?: SeatResponse
}
type Brief = keyof typeof moments
const duration = { near: 6, gentle: 7, arrival: 4.8 }
export class FurnitureClock {
  private transient?: { kind: Brief; start: number; until: number }
  private started = false
  private kind?: FurnitureArt
  private t = 0
  private cue?: LifeCue
  private dismissed?: LifeCue
  private extendedUntil?: { cue: LifeCue; until: number }
  private deskWork = false

  workDesk(active: boolean) {
    this.deskWork = active
  }

  manual(id: string, now: number) {
    const kind = furnitureAction(id)
    if (kind && Object.hasOwn(moments, kind)) {
      this.transient = { kind: kind as Brief, start: now, until: now + duration[kind as Brief] }
      this.kind = undefined
    }
  }
  acknowledgeTouch(now: number): boolean {
    if (this.transient && (this.transient.kind === 'near' || this.transient.kind === 'gentle')) {
      this.transient.until = Math.max(this.transient.until, now + 2.5)
      return true
    }
    if (this.cue && this.cue !== this.dismissed && (this.cue.action === 'near' || this.cue.action === 'gentle')) {
      this.extendedUntil = { cue: this.cue, until: Math.max(this.cue.until, now + 2.5) }
      return true
    }
    return false
  }
  interrupt() {
    this.transient = undefined
    this.extendedUntil = undefined
    if (this.cue?.action !== 'read') this.dismissed = this.cue
  }
  next(frame: FurnitureFrame | undefined, now: number, dt: number, blocked: boolean) {
    if (!frame) { this.kind = undefined; this.interrupt(); return }
    const { settings: s, cue } = frame
    const fixed = s.enabled && s.mode !== 'free' ? s.mode : undefined
    this.cue = cue
    if (!this.started && !fixed && s.enabled && s.arrival && !blocked) this.manual('life:arrival', now)
    this.started = true
    if (blocked) { this.interrupt(); return }
    const manual = this.transient
    if (manual && now >= manual.until) this.transient = undefined
    const cueUntil = cue && this.extendedUntil?.cue === cue ? Math.max(cue.until, this.extendedUntil.until) : cue?.until ?? 0
    const choice = s.enabled && cue && cue !== this.dismissed && now < cueUntil && now >= cue.since &&
      (cue.action === 'read' && s.reading || (cue.action === 'near' || cue.action === 'gentle') && s.affection)
      ? cue.action : undefined
    const next = this.deskWork ? 'write' : (this.transient?.kind ?? fixed ?? choice)
    if (next !== this.kind) { this.kind = next; this.t = 0 }
    else if (Number.isFinite(dt) && dt > 0 && dt < .5) this.t += dt
    if (!next) return
    const period = next === 'write' ? 10.3 : next === 'tea' ? Math.max(7, lifeSeconds('teaSeconds', frame.teaSeconds)) : 0
    return { kind: next, seconds: period ? this.t % period : this.t }
  }
}

// Keep art and touch zones in the same 544 × 810 coordinates. The backing
// surface follows the monitor, up to the largest 960 preset at 200%.
export function furniturePixels(cssHeight: number, dpr: number) {
  const height = Math.max(810, Math.min(1920, Math.round(cssHeight * dpr)))
  return { width: Math.round(height * 544 / 810), height }
}

// Test alpha on the currently displayed layer, including the fine spaces
// between table legs. No screen capture and no view of another window.
export function furnitureZone(kind: FurnitureArt, x: number, y: number, alpha: number): Zone {
  if (x < 0 || y < 0 || x >= 544 || y >= 810 || alpha < 30) return 'empty'
  const standing = kind === 'arrival'
  const dy = standing ? 0 : 134
  if (Math.abs(x - 272) < 85 && y < dy + 86) return 'head'
  if (Math.abs(x - 272) < 47 && y < dy + 143) return 'cheek'
  if (y > 724 && Math.abs(x - 272) < 100) return 'shoe'
  if (kind === 'read' && y > 365 && y < 423 && Math.abs(Math.abs(x - 272) - 50) < 24 ||
      kind === 'write' && y > 386 && y < 445 && (Math.abs(x - 206) < 25 || Math.abs(x - 283) < 27) ||
      kind === 'tea' && y > 255 && y < 380 && Math.abs(x - 276) < 68 ||
      !standing && y > 446 && y < 540 && Math.abs(x - 239) < 35 && ['near','gentle','chair'].includes(kind)) return 'hand'
  if (y > dy + 134 && y < dy + 192 && Math.abs(x - 272) < 95) return 'shoulder'
  if (y > 500 && y < 590 && Math.abs(x - 272) < 112 && kind !== 'write') return 'hem'
  return 'body'
}

export class FurnitureStage {
  readonly clock = new FurnitureClock()
  private art?: Artist
  private loading = false
  private generation = 0
  private idle?: ReturnType<typeof setTimeout>
  private disposed = false
  private ctx?: CanvasRenderingContext2D
  private hitCtx?: CanvasRenderingContext2D
  private hitDirty = true
  private visible?: FurnitureArt
  private last = -1
  get current(): FurnitureArt | undefined { return this.visible }
  get canNod() { return this.visible === 'read' || this.visible === 'chair' }
  get supportsTouch(): boolean {
    return this.visible === 'read' || this.visible === 'chair' ||
      this.visible === 'near' || this.visible === 'gentle' ||
      this.visible === 'write' || this.visible === 'tea'
  }

  constructor(private base: HTMLCanvasElement, private load: () => Promise<Artist>,
              private attach: (element: HTMLCanvasElement) => void, private changed: (kind?: FurnitureArt) => void) {}
  hide() {
    if (this.visible) {
      this.visible = undefined
      this.base.style.visibility = ''
      if (this.ctx) this.ctx.canvas.style.display = 'none'
      this.changed()
    }
    if (this.loading && this.idle === undefined && !this.disposed) {
      // Keep the scene warm through a gesture, a quick posture change or a
      // chat reply. A long absence should not pin the whole decoded set.
      this.idle = setTimeout(() => this.release(), 45_000)
    }
  }
  private release() {
    clearTimeout(this.idle)
    this.idle = undefined
    this.generation++
    this.loading = false
    this.art = undefined
    if (this.ctx) this.ctx.canvas.width = this.ctx.canvas.height = 1
    if (this.hitCtx) this.hitCtx.canvas.width = this.hitCtx.canvas.height = 1
  }
  private async prepare() {
    this.loading = true
    const generation = this.generation
    try {
      const art = await this.load()
      if (this.disposed || generation !== this.generation || !this.base.parentElement) return
      if (!this.ctx) {
        const overlay = document.createElement('canvas')
        overlay.setAttribute('aria-label', '露娜的生活场景')
        overlay.style.cssText = 'position:absolute;bottom:0;left:50%;transform:translateX(-50%);height:100%;width:auto;aspect-ratio:544/810;display:none;touch-action:none'
        const ctx = overlay.getContext('2d')
        if (!ctx) return
        this.hitCtx = document.createElement('canvas').getContext('2d', { willReadFrequently: true }) ?? undefined
        this.ctx = ctx
        this.attach(overlay)
        this.base.after(overlay)
      }
      if (this.hitCtx) {
        this.hitCtx.canvas.width = 136
        this.hitCtx.canvas.height = 202
      }
      this.art = art
    } catch { /* Leave the original portrait and hit map in service. */ }
  }
  draw(frame: FurnitureFrame | undefined, now: number, dt: number, blocked: boolean) {
    if (this.disposed) return
    const sample = this.clock.next(frame, now, dt, blocked)
    if (!sample) { this.hide(); return }
    if (this.idle !== undefined) {
      clearTimeout(this.idle)
      this.idle = undefined
    }
    if (!this.loading) void this.prepare()
    const c = this.ctx
    if (!this.art || !c) return
    if (this.visible === sample.kind && now >= this.last && now - this.last < .031) return
    const { width, height } = furniturePixels(this.base.clientHeight, window.devicePixelRatio)
    if (c.canvas.width !== width || c.canvas.height !== height) {
      c.canvas.width = width
      c.canvas.height = height
    }
    c.save()
    try {
      c.clearRect(0, 0, width, height)
      this.art.draw(c, sample.kind, sample.seconds, frame?.response)
      this.hitDirty = true
      this.last = now
      if (this.visible !== sample.kind) {
        this.visible = sample.kind
        c.canvas.dataset.furniture = sample.kind
        c.canvas.style.display = 'block'
        this.base.style.visibility = 'hidden'
        this.changed(sample.kind)
      }
    } catch { this.art = undefined; this.hide() }
    finally { c.restore() }
  }
  hit(clientX: number, clientY: number) {
    const c = this.ctx
    if (!this.visible || !c) return
    const rect = c.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = (clientX - rect.left) * 544 / rect.width, y = (clientY - rect.top) * 810 / rect.height
    let a = 0
    if (x >= 0 && y >= 0 && x < 544 && y < 810) {
      const h = this.hitCtx
      if (h) {
        if (this.hitDirty) {
          h.clearRect(0, 0, h.canvas.width, h.canvas.height)
          h.drawImage(c.canvas, 0, 0, h.canvas.width, h.canvas.height)
          this.hitDirty = false
        }
        a = h.getImageData(Math.floor(x * h.canvas.width / 544), Math.floor(y * h.canvas.height / 810), 1, 1).data[3]
      } else {
        a = c.getImageData(Math.floor(x * c.canvas.width / 544), Math.floor(y * c.canvas.height / 810), 1, 1).data[3]
      }
    }
    const zone = furnitureZone(this.visible, x, y, a)
    const cursor = zone === 'empty' ? 'default' : zone === 'head' || zone === 'cheek' ? 'pointer' : 'grab'
    if (c.canvas.style.cursor !== cursor) c.canvas.style.cursor = cursor
    return { zone, side: x < 272 ? -1 : 1 }
  }
  dispose() {
    this.disposed = true
    this.release()
    this.ctx?.canvas.remove()
    this.ctx = this.hitCtx = undefined
    this.base.style.visibility = ''
  }
}
