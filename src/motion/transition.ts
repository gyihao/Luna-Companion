// SPDX-License-Identifier: MPL-2.0
export type TransitionKind = 'minor' | 'major'

const DURATION: Record<TransitionKind, number> = {
  minor: 0.18,
  major: 0.24,
}

/**
 * Subtle breathing settle factor in [0, 1] that starts and ends at 0,
 * so it never deforms wooden furniture or shifts shoes off the floor.
 */
export function settleFactor(t: number): number {
  if (!Number.isFinite(t) || t <= 0 || t >= 1) return 0
  const inv = 1 - t
  return inv * inv * Math.sin(t * Math.PI)
}

/**
 * Unified lightweight scene transition overlay.
 * Snapshots the outgoing stage canvas and cross-fades it out with a smooth
 * cubic ease-out curve while exposing a subtle settle factor for the incoming frame.
 */
export class SceneTransition {
  private canvas?: HTMLCanvasElement
  private ctx?: CanvasRenderingContext2D
  private active = false
  private disposed = false
  private elapsed = 0
  private idle?: ReturnType<typeof setTimeout>
  private duration = DURATION.minor
  private kind: TransitionKind = 'minor'

  constructor(private anchor: HTMLCanvasElement) {}

  get running(): boolean {
    return this.active
  }

  get currentKind(): TransitionKind {
    return this.kind
  }

  get progress(): number {
    if (!this.active || this.duration <= 0) return 1
    return Math.max(0, Math.min(1, this.elapsed / this.duration))
  }

  settle(t?: number): number {
    return settleFactor(t ?? this.progress)
  }

  private ensureOverlay(): CanvasRenderingContext2D | undefined {
    if (this.disposed || !this.anchor.parentElement) return
    if (this.ctx && this.canvas) return this.ctx
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText =
      'position:absolute;bottom:0;left:50%;transform:translateX(-50%);height:100%;width:auto;pointer-events:none;display:none;opacity:0;z-index:2'
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    this.anchor.after(canvas)
    this.canvas = canvas
    this.ctx = ctx
    return ctx
  }

  capture(source: HTMLCanvasElement, kind: TransitionKind = 'minor'): boolean {
    if (this.disposed || !source.width || !source.height) return false
    const ctx = this.ensureOverlay()
    const canvas = this.canvas
    if (!ctx || !canvas) return false
    clearTimeout(this.idle)
    this.idle = undefined
    if (canvas.width !== source.width || canvas.height !== source.height) {
      canvas.width = source.width
      canvas.height = source.height
      canvas.style.aspectRatio = `${source.width}/${source.height}`
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, 0, 0)
    this.kind = kind
    this.duration = DURATION[kind]
    this.elapsed = 0
    this.active = true
    canvas.style.display = 'block'
    canvas.style.opacity = '1'
    return true
  }

  step(dt: number): boolean {
    if (!this.active) return false
    if (Number.isFinite(dt) && dt > 0) {
      this.elapsed += Math.min(dt, 0.1)
    }
    if (this.elapsed >= this.duration) {
      this.clear()
      return false
    }
    return true
  }

  draw(): void {
    if (!this.active || !this.canvas) return
    const u = this.progress
    const eased = 1 - Math.pow(1 - u, 3)
    const alpha = Math.max(0, 1 - eased)
    this.canvas.style.opacity = alpha.toFixed(4)
  }

  clear(): void {
    this.active = false
    this.elapsed = 0
    if (this.canvas) {
      this.canvas.style.display = 'none'
      this.canvas.style.opacity = '0'
      if (!this.disposed && this.idle === undefined && this.canvas.width > 1) {
        this.idle = setTimeout(() => {
          this.idle = undefined
          if (this.canvas && !this.active) this.canvas.width = this.canvas.height = 1
        }, 5_000)
      }
    }
  }

  dispose(): void {
    this.disposed = true
    clearTimeout(this.idle)
    this.clear()
    if (this.canvas) this.canvas.width = this.canvas.height = 1
    this.canvas?.remove()
    this.canvas = undefined
    this.ctx = undefined
  }
}
