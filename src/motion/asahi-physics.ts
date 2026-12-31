// SPDX-License-Identifier: MPL-2.0
export type TossState = 'grabbed' | 'flying' | 'dizzy' | 'returning' | 'done'
export type TossFace = 'focus' | 'effort' | 'happy' | 'blink' | 'dizzy' | 'grab'

export interface TossBounds {
  width: number
  height: number
}

export interface DustPuff {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  age: number
  life: number
  rotation: number
}

export interface TossSnapshot {
  state: TossState
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  scale: number
  sx: number
  sy: number
  face: TossFace
  starPhase: number
  haloPhase: number
  dizzyProgress: number
  bounces: number
  shaken: boolean
  landed: boolean
  dizzy: boolean
  puffs: readonly DustPuff[]
}

const GRAVITY = 980
const AIR_DRAG = 1.15
const RESTITUTION = 0.58
const BASE_RADIUS = 46
const HARD_BOUNCE_SPEED = 360
const SHAKE_SPEED = 700
const SHAKE_WINDOW = 0.6
const SHAKE_FLIPS = 4
const DIZZY_DURATION = 3.0
const VELOCITY_SAMPLES = 6

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function normalizeAngle(a: number) {
  let r = a % (Math.PI * 2)
  if (r > Math.PI) r -= Math.PI * 2
  if (r < -Math.PI) r += Math.PI * 2
  return r
}
const easeInOut = (t: number) => {
  const u = clamp(t, 0, 1)
  return u * u * (3 - 2 * u)
}

interface VelSample {
  vx: number
  vy: number
  t: number
}

export class AsahiTossPhysics {
  private readonly bounds: TossBounds
  private readonly radius: number
  private readonly scale: number
  private state: TossState = 'grabbed'
  private x: number
  private y: number
  private vx = 0
  private vy = 0
  private angle = 0
  private targetAngle = 0
  private sx = 1
  private sy = 1
  private returnX: number
  private returnY: number
  private returnStartX = 0
  private returnStartY = 0
  private returnStartAngle = 0
  private returnAge = 0
  private returnDuration = 0.62
  private time = 0
  private flyAge = 0
  private dizzyAge = 0
  private starPhase = 0
  private haloPhase = 0
  private bounces = 0
  private hardBounces = 0
  private briskToss = false
  private shaken = false
  private landed = false
  private wasDizzy = false
  private landAngle = 0
  private lastShakeSign = 0
  private flipTimes: number[] = []
  private readonly velRing: VelSample[] = []
  private velIndex = 0
  private puffs: DustPuff[] = []

  constructor(
    bounds: TossBounds,
    start: { x: number; y: number; scale: number; returnX: number; returnY: number },
  ) {
    this.bounds = {
      width: Math.max(120, bounds.width),
      height: Math.max(120, bounds.height),
    }
    this.scale = Math.max(0.25, start.scale)
    this.radius = BASE_RADIUS * this.scale
    this.x = clamp(start.x, this.radius, Math.max(this.radius, this.bounds.width - this.radius))
    this.y = clamp(start.y, this.radius, Math.max(this.radius, this.bounds.height - this.radius))
    this.returnX = start.returnX
    this.returnY = start.returnY
  }

  move(x: number, y: number, dt: number, sampleTime = this.time) {
    if (this.state !== 'grabbed') return
    const safeDt = Math.max(0.004, dt)
    const nx = clamp(x, this.radius, Math.max(this.radius, this.bounds.width - this.radius))
    const ny = clamp(y, this.radius, Math.max(this.radius, this.bounds.height - this.radius))
    const ivx = (nx - this.x) / safeDt
    const ivy = (ny - this.y) / safeDt
    this.x = nx
    this.y = ny
    this.vx = ivx
    this.vy = ivy
    this.targetAngle = clamp(-ivx * 0.00055, -0.62, 0.62)

    const sample: VelSample = { vx: ivx, vy: ivy, t: sampleTime }
    if (this.velRing.length < VELOCITY_SAMPLES) {
      this.velRing.push(sample)
    } else {
      this.velRing[this.velIndex] = sample
    }
    this.velIndex = (this.velIndex + 1) % VELOCITY_SAMPLES

    if (Math.abs(ivx) > SHAKE_SPEED) {
      const sign = ivx > 0 ? 1 : -1
      if (this.lastShakeSign !== 0 && sign !== this.lastShakeSign) {
        this.flipTimes.push(sampleTime)
        const cutoff = sampleTime - SHAKE_WINDOW
        while (this.flipTimes.length > 0 && this.flipTimes[0] < cutoff) {
          this.flipTimes.shift()
        }
        if (this.flipTimes.length >= SHAKE_FLIPS) {
          this.shaken = true
        }
      }
      this.lastShakeSign = sign
    }
  }

  release(sampleTime = this.time) {
    if (this.state !== 'grabbed') return
    const cutoff = sampleTime - 0.14
    let sumVx = 0
    let sumVy = 0
    let count = 0
    for (const s of this.velRing) {
      if (s.t >= cutoff) {
        sumVx += s.vx
        sumVy += s.vy
        count++
      }
    }
    if (count > 0) {
      this.vx = clamp(sumVx / count, -2400, 2400)
      this.vy = clamp(sumVy / count, -2400, 2400)
    } else {
      this.vx = 0
      this.vy = 0
    }
    this.briskToss = Math.hypot(this.vx, this.vy) > 480
    this.flyAge = 0
    this.state = 'flying'
  }

  setTarget(returnX: number, returnY: number) {
    this.returnX = returnX
    this.returnY = returnY
  }

  private emitPuffs(x: number, y: number, nx: number, ny: number, speed: number) {
    const count = speed > 520 ? 5 : 3
    for (let i = 0; i < count; i++) {
      const spread = ((i / Math.max(1, count - 1)) - 0.5) * 1.6
      const tx = -ny * spread
      const ty = nx * spread
      const burst = (65 + i * 22) * clamp(speed / 450, 0.5, 1.5)
      this.puffs.push({
        x: x + tx * 14,
        y: y + ty * 14,
        vx: (nx * 0.65 + tx) * burst,
        vy: (ny * 0.65 + ty) * burst - 24,
        size: (18 + (i % 3) * 7) * this.scale,
        alpha: 0.72,
        age: 0,
        life: 0.36 + (i % 3) * 0.08,
        rotation: spread * 1.4,
      })
    }
  }

  private enterReturn() {
    this.state = 'returning'
    this.returnStartX = this.x
    this.returnStartY = this.y
    this.returnStartAngle = normalizeAngle(this.angle)
    this.returnAge = 0
    const dist = Math.hypot(this.returnX - this.x, this.returnY - this.y)
    this.returnDuration = clamp(0.52 + dist / 1450, 0.52, 1.15)
  }

  step(rawDt: number): TossSnapshot {
    const dt = clamp(rawDt, 0, 0.05)
    this.time += dt

    // Decay squash/stretch back to 1
    const sqBlend = 1 - Math.exp(-dt * 12)
    this.sx = lerp(this.sx, 1, sqBlend)
    this.sy = lerp(this.sy, 1, sqBlend)

    // Update dust puffs
    if (this.puffs.length > 0) {
      const nextPuffs: DustPuff[] = []
      for (const p of this.puffs) {
        p.age += dt
        if (p.age >= p.life) continue
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.vx *= Math.exp(-dt * 4.5)
        p.vy *= Math.exp(-dt * 4.5)
        p.alpha = 0.72 * (1 - p.age / p.life)
        nextPuffs.push(p)
      }
      this.puffs = nextPuffs
    }

    const minX = this.radius
    const maxX = Math.max(minX, this.bounds.width - this.radius)
    const minY = this.radius
    const maxY = Math.max(minY, this.bounds.height - this.radius)

    if (this.state === 'grabbed') {
      const angBlend = 1 - Math.exp(-dt * 14)
      this.angle = lerp(this.angle, this.targetAngle, angBlend)
      this.targetAngle *= Math.exp(-dt * 8)
    } else if (this.state === 'flying') {
      this.flyAge += dt
      this.vy += GRAVITY * dt
      const drag = Math.exp(-dt * AIR_DRAG)
      this.vx *= drag
      this.vy *= drag
      this.x += this.vx * dt
      this.y += this.vy * dt
      this.angle += clamp(this.vx * 0.008, -12, 12) * dt

      if (this.x < minX) {
        const impact = Math.abs(this.vx)
        this.x = minX
        this.vx = Math.abs(this.vx) * RESTITUTION
        this.vy *= 0.92
        this.bounces++
        if (impact > HARD_BOUNCE_SPEED) this.hardBounces++
        this.sx = 0.78
        this.sy = 1.24
        if (impact > 90) this.emitPuffs(minX - this.radius * 0.4, this.y, 1, 0, impact)
      } else if (this.x > maxX) {
        const impact = Math.abs(this.vx)
        this.x = maxX
        this.vx = -Math.abs(this.vx) * RESTITUTION
        this.vy *= 0.92
        this.bounces++
        if (impact > HARD_BOUNCE_SPEED) this.hardBounces++
        this.sx = 0.78
        this.sy = 1.24
        if (impact > 90) this.emitPuffs(maxX + this.radius * 0.4, this.y, -1, 0, impact)
      }

      if (this.y < minY) {
        const impact = Math.abs(this.vy)
        this.y = minY
        this.vy = Math.abs(this.vy) * RESTITUTION
        this.bounces++
        if (impact > HARD_BOUNCE_SPEED) this.hardBounces++
        this.sx = 1.22
        this.sy = 0.8
        if (impact > 90) this.emitPuffs(this.x, minY - this.radius * 0.4, 0, 1, impact)
      } else if (this.y >= maxY) {
        const impact = Math.abs(this.vy)
        this.y = maxY
        if (impact > 115) {
          this.vy = -impact * RESTITUTION
          this.vx *= 0.82
          this.bounces++
          if (impact > HARD_BOUNCE_SPEED) this.hardBounces++
          this.sx = 1.26
          this.sy = 0.76
          this.emitPuffs(this.x, maxY + this.radius * 0.45, 0, -1, impact)
        } else {
          this.vy = 0
          this.vx *= Math.exp(-dt * 8.5)
        }
      }

      const nearFloor = this.y >= maxY - 2
      const speed = Math.hypot(this.vx, this.vy)
      const settled = (nearFloor && speed < 95) || (nearFloor && this.bounces >= 5) || this.flyAge > 3.6
      if (settled) {
        this.landed = true
        this.vx = 0
        this.vy = 0
        if (this.briskToss || this.hardBounces >= 2 || this.shaken) {
          this.wasDizzy = true
          this.landAngle = normalizeAngle(this.angle)
          this.angle = this.landAngle
          this.state = 'dizzy'
          this.dizzyAge = 0
        } else {
          this.enterReturn()
        }
      }
    } else if (this.state === 'dizzy') {
      this.dizzyAge += dt
      this.starPhase += dt * 3.4
      this.haloPhase += dt * 2.1
      const progress = clamp(this.dizzyAge / DIZZY_DURATION, 0, 1)
      this.angle = this.landAngle + Math.sin(this.dizzyAge * 6.4) * 0.16 * (1 - progress * 0.45)
      if (this.dizzyAge >= DIZZY_DURATION) {
        this.enterReturn()
      }
    } else if (this.state === 'returning') {
      this.returnAge += dt
      const u = clamp(this.returnAge / this.returnDuration, 0, 1)
      const k = easeInOut(u)
      const dx = this.returnX - this.returnStartX
      const dy = this.returnY - this.returnStartY
      const dist = Math.hypot(dx, dy)
      // Natural curved Bezier arc bowing outward & upward so return avoids slicing across Luna's face
      const arcHeight = clamp(dist * 0.24, 36, 165)
      const sideBow = clamp(dx * 0.14, -70, 70)
      const midX = (this.returnStartX + this.returnX) * 0.5 + sideBow
      const midY = (this.returnStartY + this.returnY) * 0.5 - arcHeight
      const inv = 1 - k
      this.x = inv * inv * this.returnStartX + 2 * inv * k * midX + k * k * this.returnX
      this.y = inv * inv * this.returnStartY + 2 * inv * k * midY + k * k * this.returnY
      // Post-dizzy recovery wobble during the first 35% of return
      const wobble = this.wasDizzy && u < 0.45 ? Math.sin(u * 22) * 0.15 * (1 - u / 0.45) : 0
      this.angle = lerp(this.returnStartAngle, 0, k) + wobble
      if (u >= 1) {
        this.x = this.returnX
        this.y = this.returnY
        this.angle = 0
        this.state = 'done'
      }
    }

    const returnU = this.state === 'returning' ? clamp(this.returnAge / this.returnDuration, 0, 1) : 1
    const face: TossFace =
      this.state === 'dizzy' ? 'dizzy'
        : this.state === 'grabbed' ? (this.shaken ? 'dizzy' : 'grab')
          : this.state === 'flying' ? (this.shaken ? 'dizzy' : 'effort')
            : this.state === 'returning' && this.wasDizzy && returnU < 0.22 ? 'dizzy'
              : this.state === 'returning' && this.wasDizzy && returnU < 0.35 ? 'blink'
                : 'happy'

    return {
      state: this.state,
      x: this.x,
      y: this.y,
      vx: this.vx,
      vy: this.vy,
      angle: this.angle,
      scale: this.scale,
      sx: this.sx,
      sy: this.sy,
      face,
      starPhase: this.starPhase,
      haloPhase: this.haloPhase,
      dizzyProgress: this.state === 'dizzy' ? clamp(this.dizzyAge / DIZZY_DURATION, 0, 1) : 0,
      bounces: this.bounces,
      shaken: this.shaken,
      landed: this.landed,
      dizzy: this.wasDizzy || this.state === 'dizzy',
      puffs: this.puffs,
    }
  }
}
