// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'
import type { AsahiGlance } from './behavior-scheduler'

export type AsahiConfig = {
  enabled: boolean
  mode?: 'smart' | 'off' | 'work' | 'always'
  alwaysCount?: number
  count: number
  hidden?: boolean
  directingCount?: number
}
type CoreFace = 'focus' | 'effort' | 'happy' | 'blink'
type OptionalFace = 'dizzy' | 'grab'
type Face = CoreFace | OptionalFace
export interface AsahiManifest {
  sprites: Record<CoreFace, string> & Partial<Record<OptionalFace, string>>
  fx?: {
    'star-gold'?: string
    'star-soft'?: string
    'dizzy-ring'?: string
    'puff-dust'?: string
    'pop-cloud-main'?: string
    'pop-cloud-puff'?: string
  }
  pat?: {
    src: string; x: number; y: number; width: number; height: number
    contact: { x: number; y: number; width: number; height: number }
  }
  layout: {
    referenceFrame: [number, number]
    tileCentersInFrame: [number, number][]
    upperBodyCanvas: [number, number]
    normalTileSize: [number, number]
    maxVisible: number
  }
}
export type Sprites = Record<CoreFace, HTMLImageElement> & Partial<Record<OptionalFace, HTMLImageElement>>
export type FxImages = Partial<Record<'pop-cloud-main' | 'pop-cloud-puff' | 'star-soft', HTMLImageElement>>
type Point = { x: number; y: number }
export type SmokeParticle = {
  x: number; y: number; vx: number; vy: number; size: number; alpha: number; rotation: number
  kind: 'main' | 'puff' | 'star'
  layer: 'front' | 'back'
}
export type Helper = Point & {
  slot: number; face: Face; alpha: number; angle: number; scale: number; sx: number; sy: number; exploring: boolean
  layer: 'front' | 'back'
}
export type AsahiBounds = { minX: number; maxX: number; minY: number; maxY: number }
type Frame = {
  count: number; drop: number; moving: boolean; working: boolean; hidden: boolean
  enabled: boolean; mode?: 'smart' | 'off' | 'work' | 'always'; alwaysCount?: number
  showTag?: boolean
  furniture?: 'write' | 'chair' | 'seated'
  allowGlance: boolean; asahiGlance?: AsahiGlance
  raising?: boolean
  reserved?: number
  protectedSlots?: ReadonlySet<number>
  bounds?: AsahiBounds
}

const turn = 2 * Math.PI
const unit = (t: number) => Math.max(0, Math.min(1, t))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
function ease(t: number) {
  const k = unit(t)
  return k * k * (3 - 2 * k)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// ASAHI-15 uses the *frame*, including its narrow side gutters. The portrait
// itself is centred at its original aspect ratio in both crops.
export function anchors(layout: AsahiManifest['layout']) {
  const [width, height] = layout.upperBodyCanvas
  const [frameWidth, frameHeight] = layout.referenceFrame
  const ratio = height / frameHeight
  return layout.tileCentersInFrame.map(([x, y]) => ({
    x: width / 2 + (x - frameWidth / 2) * ratio, y: y * ratio,
  }))
}

// One clock per helper. The crest, lateral turn and blink deliberately land on
// different beats. Only the whole wool toy tilts; its drawing never deforms.
const rhythms = [
  { period: 3.85, phase: .23, drift: 8, lift: 11, blink: 4.34, expression: 9.7 },
  { period: 4.67, phase: 2.9, drift: 10, lift: 14, blink: 5.17, expression: 11.6 },
  { period: 3.32, phase: 4.5, drift: 7, lift: 12, blink: 3.87, expression: 8.3 },
]
function expression(slot: number, age: number, visit: number): Face {
  const rhythm = rhythms[slot]
  const beat = (age + [.45, 1.6, 2.63][slot]) % rhythm.blink
  if (beat < .145) return 'blink'
  if (visit > .65) return 'happy'
  const cycle = (age + [0, 4.55, 6.53][slot]) % rhythm.expression
  if (cycle > 7.05 && cycle < 7.96) return 'happy'
  if (cycle > 3.8 && cycle < 6.81) return 'effort'
  return 'focus'
}

export type PerchKind = 'write' | 'chair' | 'seated'
// Calibrated artwork offsets.
export const APPROVED_PERCHES: Record<PerchKind, { artX: number; artYTotal: number; scale: number; layer: 'front' | 'back'; side: -1 | 1 }> = {
  write: { artX: 808.481, artYTotal: 1143.785, scale: 0.80, layer: 'front', side: 1 },
  chair: { artX: 802.951, artYTotal: 789.809, scale: 0.80, layer: 'back', side: 1 },
  seated: { artX: 266.457, artYTotal: 741.470, scale: 0.81, layer: 'back', side: -1 },
}

export interface BodyEnvelope {
  leftX: number
  rightX: number
  topY: number
}

/**
 * Pixel-calibrated horizontal silhouette envelope of Luna (including flowing silver hair,
 * ribbons, sleeves, skirt, and furniture) measured from idle and standing artwork.
 * Layer switches are ONLY permitted when the entire plush contour is strictly outside this envelope.
 */
export function lunaBodyEnvelope(yTotal: number, drop: number, furniture?: PerchKind): BodyEnvelope {
  const y = yTotal - drop
  const topY = 80 + drop
  let leftX = 288
  let rightX = 820
  if (y < 200) {
    leftX = 290
    rightX = 816
  } else if (y < 450) {
    leftX = 288
    rightX = 820
  } else if (y < 760) {
    // Flowing silver hair spreads wide around shoulders
    leftX = 140
    rightX = 958
  } else if (y < 1180) {
    // Widest flowing hair tips + sleeves
    leftX = 40
    rightX = 1052
  } else if (y < 1550) {
    // Lower hair + skirt flare
    leftX = 120
    rightX = 910
  } else {
    // Lower skirt / legs / ankles
    leftX = 260
    rightX = 830
  }
  if (furniture === 'write' && y >= 520 && y <= 1180) {
    leftX = Math.min(leftX, 130)
    rightX = Math.max(rightX, 960)
  }
  if ((furniture === 'chair' || furniture === 'seated') && y >= 260 && y <= 1020) {
    leftX = Math.min(leftX, 140)
    rightX = Math.max(rightX, 950)
  }
  return { leftX, rightX, topY }
}

/**
 * Returns true ONLY when the entire rendered plush contour (including safety margin)
 * is completely clear of Luna's hair and body silhouette.
 */
export function isClearOfSilhouette(x: number, yTotal: number, scale: number, env: BodyEnvelope): boolean {
  const halfW = 134 * scale
  const halfH = 134 * scale
  if (yTotal + halfH <= env.topY) return true
  return (x + halfW <= env.leftX) || (x - halfW >= env.rightX)
}

type BackPassState = {
  targetSide: -1 | 1
  phase: 'staging' | 'gliding'
  stageX: number
  exitX: number
  y: number
}

type PerchPhase = 'none' | 'approach_side' | 'approach_target' | 'settled' | 'takeoff'

type OrbitState = {
  age: number
  duration: number
  cx: number
  cy: number
  rx: number
  ry: number
  dir: -1 | 1
}

type SlotState = {
  age: number
  progress: number
  delay: number
  wanted: boolean
  initialized: boolean
  x: number
  y: number
  vx: number
  vy: number
  tx: number
  ty: number
  retargetIn: number
  perchIn: number
  perchLeft: number
  perchFace: 'focus' | 'happy'
  perchKind?: PerchKind
  perchPhase: PerchPhase
  perchLandAge: number
  takeoffAge: number
  layer: 'front' | 'back'
  visualScale: number
  backPass?: BackPassState
  orbit?: OrbitState
  tossed: boolean
  hopAge: number
}

function defaultBounds(drop: number): AsahiBounds {
  return { minX: 120, maxX: 966, minY: 140, maxY: 1380 + drop }
}

function pushOutsideEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  const dx = x - cx
  const dy = y - cy
  const nx = dx / rx
  const ny = dy / ry
  const d = Math.hypot(nx, ny)
  if (d >= 1) return { x, y }
  if (d < 1e-4) return { x: cx + rx, y: cy }
  const inv = 1 / d
  return { x: cx + dx * inv, y: cy + dy * inv }
}

function ellipseAvoidance(x: number, y: number, cx: number, cy: number, rx: number, ry: number, strength: number) {
  const dx = x - cx
  const dy = y - cy
  const nx = dx / rx
  const ny = dy / ry
  const d = Math.hypot(nx, ny)
  if (d >= 1 || d < 1e-4) return { fx: 0, fy: 0 }
  const push = (1 - d) * (1 - d) * strength
  return { fx: (nx / d) * push, fy: (ny / d) * push }
}

export class AsahiTeam {
  private readonly centers: Point[]
  private readonly slots: SlotState[]
  private visitor = -1
  private visitAge = 0
  private retreat = 0
  private nextVisit = 10
  private nextOrbitIn = 26
  private target?: AsahiGlance
  private lookAge = 0
  private lookExit = 0
  private lastCount = 0
  private lastSide = 1
  private penSpace = 0
  private smokes: Array<SmokeParticle & { age: number; life: number }> = []

  constructor(layout: AsahiManifest['layout'], private random: () => number = Math.random) {
    this.centers = anchors(layout)
    this.slots = rhythms.map((_, i) => ({
      age: 0, progress: 0, delay: 0, wanted: false, initialized: false,
      x: this.centers[i]?.x ?? 543, y: this.centers[i]?.y ?? 420,
      vx: 0, vy: 0,
      tx: this.centers[i]?.x ?? 543, ty: this.centers[i]?.y ?? 420,
      retargetIn: 3 + i * 1.4,
      perchIn: 9 + i * 4,
      perchLeft: 0,
      perchFace: 'focus',
      perchKind: undefined,
      perchPhase: 'none',
      perchLandAge: -1,
      takeoffAge: 0,
      layer: 'front',
      visualScale: 1,
      backPass: undefined,
      orbit: undefined,
      tossed: false,
      hopAge: -1,
    }))
  }

  setTossed(slot: number, active: boolean) {
    const s = this.slots[slot]
    if (!s) return
    s.tossed = active
    if (active) {
      s.perchKind = undefined
      s.perchPhase = 'none'
      s.perchLeft = 0
      s.backPass = undefined
      s.orbit = undefined
    }
  }

  finishToss(slot: number, artX: number, artY: number) {
    const s = this.slots[slot]
    if (!s) return
    s.tossed = false
    s.initialized = true
    s.wanted = true
    s.progress = 1
    s.x = artX
    s.y = artY
    s.vx = 0
    s.vy = 0
    s.tx = artX
    s.ty = artY
    s.retargetIn = 1.8
    s.perchLeft = 0
    s.perchKind = undefined
    s.perchPhase = 'none'
    s.perchLandAge = -1
    s.backPass = undefined
    s.orbit = undefined
    s.layer = 'front'
    s.visualScale = 1
  }

  /**
   * Seamless post-pat handoff for manual / encourage / welcome pats:
   * resumes cruise from the exact last pat position with zero fade-out and zero re-entry smoke.
   */
  handoffFromPat(slot: number, artX: number, artY: number, _angle = 0, _face: Face = 'happy') {
    const s = this.slots[slot]
    if (!s) return
    s.tossed = false
    s.initialized = true
    s.wanted = true
    s.progress = 1
    s.delay = 0
    s.x = artX
    s.y = artY
    s.vx = 0
    s.vy = 0
    s.tx = artX
    s.ty = artY
    s.retargetIn = 1.4
    s.perchLeft = 0
    s.perchKind = undefined
    s.perchPhase = 'none'
    s.perchLandAge = -1
    s.backPass = undefined
    s.orbit = undefined
    s.layer = 'front'
    s.visualScale = 1
  }

  /**
   * Clears a slot after a genuine 'complete' pat departure so it never ghost-fades.
   */
  clearSlot(slot: number) {
    const s = this.slots[slot]
    if (!s) return
    s.wanted = false
    s.progress = 0
    s.age = 0
    s.delay = 0
    s.initialized = false
    s.perchKind = undefined
    s.perchPhase = 'none'
    s.perchLeft = 0
    s.backPass = undefined
    s.orbit = undefined
    s.layer = 'front'
    s.visualScale = 1
  }

  hopSpin(slot: number) {
    const s = this.slots[slot]
    if (!s) return
    s.hopAge = 0
  }

  private emitSmoke(x: number, y: number, kind: 'enter' | 'exit', layer: 'front' | 'back') {
    const isEnter = kind === 'enter'
    const count = isEnter ? 4 : 3
    for (let i = 0; i < count; i++) {
      const a = (i / count) * turn + (this.random() - 0.5) * 0.6
      const spd = (isEnter ? 58 : 36) + this.random() * 42
      this.smokes.push({
        x: x + Math.cos(a) * (isEnter ? 12 : 8),
        y: y + Math.sin(a) * (isEnter ? 12 : 8),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (isEnter ? 16 : 8),
        size: (i === 0 ? (isEnter ? 196 : 164) : (isEnter ? 118 : 96)) * (0.9 + this.random() * 0.22),
        alpha: isEnter ? 0.94 : 0.84,
        rotation: (this.random() - 0.5) * 1.4,
        kind: i === 0 ? 'main' : 'puff',
        layer,
        age: 0,
        life: isEnter ? 0.38 : 0.30,
      })
    }
    if (isEnter && this.random() < 0.65) {
      this.smokes.push({
        x: x + (this.random() - 0.5) * 58,
        y: y - 46 - this.random() * 26,
        vx: (this.random() - 0.5) * 28,
        vy: -38,
        size: 64,
        alpha: 0.92,
        rotation: this.random() * 1.2,
        kind: 'star',
        layer,
        age: 0,
        life: 0.38,
      })
    }
  }

  getProtectedSlots(): Set<number> {
    const set = new Set<number>()
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]
      if (s.tossed || s.hopAge >= 0) set.add(i)
    }
    return set
  }

  reset() {
    this.penSpace = 0
    this.target = undefined
    this.lastCount = 0
    this.visitor = -1
    this.retreat = 0
    this.nextVisit = 10
    this.nextOrbitIn = 26
    this.smokes = []
    for (const [i, slot] of this.slots.entries()) {
      slot.age = slot.progress = slot.delay = 0
      slot.wanted = false
      slot.initialized = false
      slot.x = this.centers[i]?.x ?? 543
      slot.y = this.centers[i]?.y ?? 420
      slot.vx = slot.vy = 0
      slot.tx = slot.x
      slot.ty = slot.y
      slot.retargetIn = 3 + i * 1.4
      slot.perchIn = 9 + i * 4
      slot.perchLeft = 0
      slot.perchKind = undefined
      slot.perchPhase = 'none'
      slot.perchLandAge = -1
      slot.takeoffAge = 0
      slot.layer = 'front'
      slot.visualScale = 1
      slot.backPass = undefined
      slot.orbit = undefined
      slot.tossed = false
      slot.hopAge = -1
    }
  }

  get active() { return this.lastCount > 0 || this.target !== undefined || this.slots.some(s => s.progress > 0) }

  private pickWaypoint(i: number, b: AsahiBounds, drop: number, perch: boolean, preferSide?: -1 | 1): Point {
    const minX = b.minX
    const maxX = Math.max(minX + 40, b.maxX)
    const minY = b.minY - drop
    const maxY = Math.max(minY + 40, b.maxY - drop)
    const r = 80
    if (perch) {
      const spots: Point[] = [
        { x: 245, y: 620 },
        { x: 855, y: 630 },
        { x: 255, y: 400 },
        { x: 840, y: 395 },
      ]
      const chosen = spots[Math.floor(this.random() * spots.length)]
      const px = clamp(chosen.x + (this.random() - .5) * 40, minX, maxX)
      const py = clamp(chosen.y + (this.random() - .5) * 44, minY, maxY)
      const p1 = pushOutsideEllipse(px, py, 561, 286, 195 + r, 185 + r)
      const p2 = pushOutsideEllipse(p1.x, p1.y, 562, 685, 255 + r, 240 + r)
      return { x: clamp(p2.x, minX, maxX), y: clamp(p2.y, minY, maxY) }
    }
    type Zone = { x0: number; x1: number; y0: number; y1: number; weight: number; side: -1 | 0 | 1 }
    const fullBody = maxY > 1350
    const leftMax = Math.max(minX + 20, Math.min(265, minX + (543 - minX) * 0.65))
    const rightMin = Math.min(maxX - 20, Math.max(825, maxX - (maxX - 543) * 0.65))
    const zones: Zone[] = [
      { x0: minX, x1: leftMax, y0: 180, y1: 520, weight: 1.1, side: -1 }, // left upper/shoulder
      { x0: rightMin, x1: maxX, y0: 180, y1: 520, weight: 1.1, side: 1 }, // right upper/shoulder
      { x0: minX, x1: leftMax, y0: 520, y1: 860, weight: 1.1, side: -1 }, // left folio/arm
      { x0: rightMin, x1: maxX, y0: 520, y1: 860, weight: 1.1, side: 1 }, // right folio/arm
    ]
    if (maxY > 900) {
      const midEnd = Math.min(maxY, 1380)
      zones.push(
        { x0: minX, x1: Math.max(minX + 20, leftMax + 15), y0: 860, y1: midEnd, weight: fullBody ? 2.1 : 1.6, side: -1 }, // left waist/hip
        { x0: Math.min(maxX - 20, rightMin - 15), x1: maxX, y0: 860, y1: midEnd, weight: fullBody ? 2.1 : 1.6, side: 1 }, // right waist/hip
      )
    }
    if (maxY > 1380) {
      const lowEnd = Math.min(maxY, 2000)
      zones.push(
        { x0: minX, x1: Math.max(minX + 20, 310), y0: 1380, y1: lowEnd, weight: 2.1, side: -1 }, // left skirt/legs/ankle
        { x0: Math.min(maxX - 20, 780), x1: maxX, y0: 1380, y1: lowEnd, weight: 2.1, side: 1 }, // right skirt/legs/ankle
      )
    }
    let valid = zones.filter(z => z.x1 >= minX && z.x0 <= maxX && z.y1 >= minY && z.y0 <= maxY)
    if (preferSide) {
      const sided = valid.filter(z => z.side === preferSide)
      if (sided.length > 0) valid = sided
    }
    const totalW = valid.reduce((acc, z) => acc + z.weight, 0)
    let pick = this.random() * totalW
    let zone = valid[0] ?? { x0: minX, x1: maxX, y0: minY, y1: maxY, weight: 1, side: 0 }
    for (const z of valid) {
      pick -= z.weight
      if (pick <= 0) { zone = z; break }
    }
    const rawX = mix(Math.max(minX, zone.x0), Math.min(maxX, zone.x1), this.random())
    const rawY = mix(Math.max(minY, zone.y0), Math.min(maxY, zone.y1), this.random())
    // Keep front-layer waypoints strictly clear of Luna's face & chest
    let p = pushOutsideEllipse(rawX, rawY, 543, 315, 305, 260)
    p = pushOutsideEllipse(p.x, p.y, 562, 685, 255 + r, 240 + r)
    for (const [j, other] of this.slots.entries()) {
      if (j === i || other.progress <= 0) continue
      const dx = p.x - other.tx
      const dy = p.y - other.ty
      const dist = Math.hypot(dx, dy)
      if (dist > 1e-3 && dist < 350) {
        const push = (350 - dist) * 0.78
        p.x += (dx / dist) * push
        p.y += (dy / dist) * push
      }
    }
    return { x: clamp(p.x, minX, maxX), y: clamp(p.y, minY, maxY) }
  }

  private tryPlanBackPass(s: SlotState, targetX: number, targetY: number, bounds: AsahiBounds, drop: number, furniture?: PerchKind): boolean {
    const fromSide: -1 | 1 = s.x < 543 ? -1 : 1
    const toSide: -1 | 1 = targetX < 543 ? -1 : 1
    if (fromSide === toSide) return false
    const margin = 134 * s.visualScale + 26
    // Try candidate crossing heights: current midpoint first, then narrower hair/leg bands
    const candidates = [
      clamp((s.y + targetY) * 0.5, bounds.minY - drop + 60, bounds.maxY - drop - 60),
      ...(bounds.maxY - drop > 1600 && (s.y > 720 || this.random() < 0.55)
        ? [clamp(1680, bounds.minY - drop + 60, bounds.maxY - drop - 60), clamp(260, bounds.minY - drop + 60, bounds.maxY - drop - 60)]
        : [clamp(260, bounds.minY - drop + 60, bounds.maxY - drop - 60), clamp(1680, bounds.minY - drop + 60, bounds.maxY - drop - 60)]),
    ]
    for (const yMid of candidates) {
      const envHi = lunaBodyEnvelope(yMid + drop - 20, drop, furniture)
      const envLo = lunaBodyEnvelope(yMid + drop + 20, drop, furniture)
      const leftClearX = Math.min(envHi.leftX, envLo.leftX) - margin
      const rightClearX = Math.max(envHi.rightX, envLo.rightX) + margin
      if (leftClearX >= bounds.minX + 6 && rightClearX <= bounds.maxX - 6) {
        const stageX = fromSide === -1 ? leftClearX : rightClearX
        const exitX = toSide === -1 ? leftClearX : rightClearX
        s.backPass = { targetSide: toSide, phase: 'staging', stageX, exitX, y: yMid }
        s.tx = stageX
        s.ty = yMid
        return true
      }
    }
    return false
  }

  step(dt: number, frame: Frame, pose?: Pose) {
    const slots: Helper[] = []
    const mode = frame.mode ?? (frame.enabled ? 'smart' : 'off')
    if (frame.hidden || !frame.enabled || mode === 'off') {
      this.reset()
      return { count: 0, visible: 0, tag: '', glance: 0, slots, smokes: [] as SmokeParticle[] }
    }
    // Step active comic smoke particles
    if (this.smokes.length > 0) {
      const nextSmokes: Array<SmokeParticle & { age: number; life: number }> = []
      for (const p of this.smokes) {
        p.age += dt
        if (p.age >= p.life) continue
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.vx *= Math.exp(-dt * 4.2)
        p.vy *= Math.exp(-dt * 4.2)
        p.alpha = (1 - p.age / p.life) * (p.kind === 'main' ? 0.94 : 0.82)
        nextSmokes.push(p)
      }
      this.smokes = nextSmokes
    }
    const baseCount = mode === 'always'
      ? Math.max(frame.alwaysCount ?? 1, frame.working ? frame.count : 0)
      : (frame.working ? frame.count : 0)
    const count = !frame.moving && Number.isSafeInteger(baseCount) && baseCount > 0
      ? baseCount : 0
    const n = Math.min(count, this.centers.length)
    const bounds = frame.bounds ?? defaultBounds(frame.drop)
    const minX = bounds.minX
    const maxX = Math.max(minX + 40, bounds.maxX)
    const minY = bounds.minY - frame.drop
    const maxY = Math.max(minY + 40, bounds.maxY - frame.drop)
    this.penSpace = unit(this.penSpace + dt * (frame.raising ? 1 / .26 : -1 / .42))
    const glance = this.look(dt, frame, pose)
    if (n === 0) this.nextVisit = 10
    if (!frame.allowGlance || this.visitor >= n || !n || this.retreat > 0) {
      if (this.visitor >= 0) this.retreat += dt / .32
    } else if (this.visitor < 0 && this.target === undefined && (this.nextVisit -= dt) <= 0) {
      this.visitor = Math.floor(this.random() * n)
      this.visitAge = 0
      this.nextVisit = 15 + this.random() * 14
    }
    if (this.visitor >= 0 && ((this.visitAge += dt) >= 2.64 || this.retreat >= 1)) {
      this.visitor = -1
      this.retreat = 0
    }

    let added = 0
    let removed = 0
    const activeIndices: number[] = []
    for (const [i, s] of this.slots.entries()) {
      if (i === frame.reserved) {
        if (frame.protectedSlots?.has(i)) {
          // Borrowed by manual/encourage/welcome pat: keep alive for seamless handoffFromPat.
          s.wanted = true
          s.progress = 1
          s.initialized = true
        } else {
          // Borrowed by 'complete' pat: clear so completed helper never ghost-fades.
          s.wanted = false
          s.progress = 0
          s.age = 0
          s.delay = 0
          s.initialized = false
        }
        continue
      }
      const isProtected = s.tossed || s.hopAge >= 0 || !!frame.protectedSlots?.has(i)
      const wanted = i < n || isProtected
      if (wanted !== s.wanted) {
        s.wanted = wanted
        s.delay = frame.moving ? 0 : (wanted && !s.progress ? .14 * added++ : (!wanted && s.progress > 0 ? .045 * removed++ : 0))
        if (!wanted && s.progress > 0.5 && s.initialized && !frame.moving) {
          this.emitSmoke(s.x, s.y + frame.drop, 'exit', s.layer)
        }
      }
      if (!wanted && !s.progress) continue
      const step = Math.max(0, dt - s.delay)
      s.delay = Math.max(0, s.delay - dt)
      s.progress = unit(s.progress + step * (wanted ? 1 / .38 : frame.moving ? -5.5 : -1 / .30))
      if (s.progress === 0) {
        s.age = 0
        s.initialized = false
        s.backPass = undefined
        s.orbit = undefined
        s.perchKind = undefined
        s.perchPhase = 'none'
        s.layer = 'front'
        s.visualScale = 1
        continue
      }
      if (!s.initialized) {
        const center = this.centers[i]
        s.x = clamp(center.x, minX, maxX)
        s.y = clamp(center.y, minY, maxY)
        s.vx = 0
        s.vy = 0
        const preferSide: -1 | 1 = i === 1 ? -1 : 1
        const wp = this.pickWaypoint(i, bounds, frame.drop, false, preferSide)
        s.tx = wp.x
        s.ty = wp.y
        s.retargetIn = 4.5 + this.random() * 4.5
        s.perchIn = 9 + this.random() * 8
        s.perchLeft = 0
        s.perchKind = undefined
        s.perchPhase = 'none'
        s.perchLandAge = -1
        s.takeoffAge = 0
        s.layer = 'front'
        s.visualScale = 1
        s.backPass = undefined
        s.orbit = undefined
        s.initialized = true
        this.emitSmoke(s.x, s.y + frame.drop, 'enter', 'front')
      }
      s.age += step
      activeIndices.push(i)
    }

    const r = 80
    const physDt = Math.min(dt, 0.05)
    const anyOrbiting = activeIndices.some(idx => !!this.slots[idx].orbit)
    if (!anyOrbiting && activeIndices.length > 0) {
      this.nextOrbitIn = Math.max(0, this.nextOrbitIn - physDt)
    }

    // A zero-time redraw still updates visibility and applies the pose offset.
    // Reapplying the face and sibling constraints without advancing time would
    // move a helper again wherever the two constraints meet.
    const physicsIndices = physDt > 0 ? activeIndices : []
    for (const i of physicsIndices) {
      const s = this.slots[i]
      if (s.tossed) continue

      // 1. Handle active furniture change during perch -> smooth takeoff, never snap!
      if (s.perchKind && s.perchPhase !== 'takeoff' && frame.furniture !== s.perchKind) {
        const spec = APPROVED_PERCHES[s.perchKind]
        const env = lunaBodyEnvelope(s.y + frame.drop, frame.drop, s.perchKind)
        const margin = 126 * 1.0 + 24
        s.perchPhase = 'takeoff'
        s.takeoffAge = 0
        s.perchLeft = 0
        s.tx = clamp(spec.side === 1 ? env.rightX + margin : env.leftX - margin, minX, maxX)
        s.ty = clamp(s.y - 36, minY, maxY)
      }

      // 2. Smooth 5-phase furniture perch state machine
      if (s.perchKind) {
        const spec = APPROVED_PERCHES[s.perchKind]
        const targetY = spec.artYTotal - frame.drop
        const env = lunaBodyEnvelope(s.y + frame.drop, frame.drop, s.perchKind)
        const clearNow = isClearOfSilhouette(s.x, s.y + frame.drop, s.visualScale, env)

        if (s.perchPhase === 'approach_side') {
          const margin = 126 * s.visualScale + 22
          const sideX = clamp(spec.side === 1 ? env.rightX + margin : env.leftX - margin, minX, maxX)
          s.tx = sideX
          s.ty = clamp(targetY - 24, minY, maxY)
          const onRightSide = spec.side === 1 ? s.x >= env.rightX + 100 : s.x <= env.leftX - 100
          if (clearNow && onRightSide && Math.hypot(s.tx - s.x, s.ty - s.y) <= 44) {
            // Safe outside silhouette: switch layer if needed, then glide to exact perch!
            s.layer = spec.layer
            s.perchPhase = 'approach_target'
            s.tx = spec.artX
            s.ty = targetY
          }
        } else if (s.perchPhase === 'approach_target') {
          s.tx = spec.artX
          s.ty = targetY
          const dist = Math.hypot(s.tx - s.x, s.ty - s.y)
          // Smoothly ease visualScale from 1.0 -> spec.scale as we approach within 220px
          const scaleTarget = dist < 220 ? mix(spec.scale, 1.0, ease(dist / 220)) : 1.0
          s.visualScale = mix(s.visualScale, scaleTarget, 1 - Math.exp(-physDt * 9))
          if (dist <= 8) {
            s.x = s.tx
            s.y = s.ty
            s.vx = 0
            s.vy = 0
            s.visualScale = spec.scale
            s.perchPhase = 'settled'
            s.perchLandAge = 0
            continue
          }
        } else if (s.perchPhase === 'settled') {
          s.x = spec.artX
          s.y = targetY
          s.vx = 0
          s.vy = 0
          s.visualScale = spec.scale
          if (s.perchLandAge >= 0) {
            s.perchLandAge += physDt
            if (s.perchLandAge >= 0.34) s.perchLandAge = -1
          }
          s.perchLeft = Math.max(0, s.perchLeft - physDt)
          if (s.perchLeft === 0) {
            const margin = 126 * 1.0 + 26
            s.perchPhase = 'takeoff'
            s.takeoffAge = 0
            s.tx = clamp(spec.side === 1 ? env.rightX + margin : env.leftX - margin, minX, maxX)
            s.ty = clamp(targetY - 46, minY, maxY)
          }
          continue
        } else if (s.perchPhase === 'takeoff') {
          s.takeoffAge += physDt
          // Smoothly restore visualScale from spec.scale -> 1.0 over ~0.48s
          s.visualScale = mix(s.visualScale, 1.0, 1 - Math.exp(-physDt * 6.5))
          const dist = Math.hypot(s.tx - s.x, s.ty - s.y)
          if ((dist <= 18 || s.takeoffAge >= 0.65) && (s.layer === 'front' || clearNow)) {
            s.layer = 'front'
            s.perchKind = undefined
            s.perchPhase = 'none'
            s.perchLandAge = -1
            s.perchIn = 10 + this.random() * 8
            const wp = this.pickWaypoint(i, bounds, frame.drop, false, spec.side)
            s.tx = wp.x
            s.ty = wp.y
            s.retargetIn = 4.5 + this.random() * 4.5
          }
        }
      } else if (s.backPass) {
        // 3. Planned behind-pass with strict layer lock
        const bp = s.backPass
        const envHi = lunaBodyEnvelope(s.y + frame.drop - 18, frame.drop, frame.furniture)
        const envLo = lunaBodyEnvelope(s.y + frame.drop + 18, frame.drop, frame.furniture)
        const clearNow = isClearOfSilhouette(s.x, s.y + frame.drop - 18, s.visualScale, envHi) &&
          isClearOfSilhouette(s.x, s.y + frame.drop + 18, s.visualScale, envLo)
        if (bp.phase === 'staging') {
          s.tx = bp.stageX
          s.ty = bp.y
          if (clearNow && Math.hypot(s.tx - s.x, s.ty - s.y) <= 28) {
            // Switch to back layer strictly outside Luna's silhouette (including bobY margin)!
            s.layer = 'back'
            bp.phase = 'gliding'
            s.tx = bp.exitX
            s.ty = bp.y
          }
        } else {
          // Gliding behind Luna: layer locked to 'back' until 100% clear on opposite side!
          s.layer = 'back'
          s.tx = bp.exitX
          s.ty = bp.y
          const rightEdge = Math.max(envHi.rightX, envLo.rightX)
          const leftEdge = Math.min(envHi.leftX, envLo.leftX)
          const reachedTargetSide = bp.targetSide === 1
            ? s.x >= rightEdge + 126 * s.visualScale + 4
            : s.x <= leftEdge - 126 * s.visualScale - 4
          if (clearNow && reachedTargetSide) {
            s.layer = 'front'
            s.backPass = undefined
            const wp = this.pickWaypoint(i, bounds, frame.drop, false, bp.targetSide)
            s.tx = wp.x
            s.ty = wp.y
            s.retargetIn = 4.5 + this.random() * 4.5
          }
        }
      } else if (s.orbit) {
        // 4. Playful occasional fast orbit on current clear side (2.2~2.8s)
        const o = s.orbit
        o.age += physDt
        const u = unit(o.age / o.duration)
        const theta = u * turn * 2 * o.dir
        s.x = clamp(o.cx + Math.cos(theta) * o.rx, minX, maxX)
        s.y = clamp(o.cy + Math.sin(theta) * o.ry, minY, maxY)
        s.vx = -Math.sin(theta) * o.rx * (turn * 2 / o.duration) * o.dir * 0.25
        s.vy = Math.cos(theta) * o.ry * (turn * 2 / o.duration) * o.dir * 0.25
        if (o.age >= o.duration) {
          s.orbit = undefined
          this.nextOrbitIn = 28 + this.random() * 22
          const wp = this.pickWaypoint(i, bounds, frame.drop, false)
          s.tx = wp.x
          s.ty = wp.y
          s.retargetIn = 4.0 + this.random() * 4.0
        }
        continue
      } else {
        // 5. Normal front-layer cruise + gentle visualScale restoration
        s.visualScale = mix(s.visualScale, 1.0, 1 - Math.exp(-physDt * 6.5))
        if (s.perchLeft > 0) {
          s.perchLeft = Math.max(0, s.perchLeft - physDt)
          if (s.perchLeft === 0) {
            s.perchIn = 9 + this.random() * 8
            const wp = this.pickWaypoint(i, bounds, frame.drop, false)
            if (this.random() < 0.32 && this.tryPlanBackPass(s, wp.x, wp.y, bounds, frame.drop, frame.furniture)) {
              // planned behind-pass
            } else {
              s.tx = wp.x
              s.ty = wp.y
              s.retargetIn = 4.5 + this.random() * 4.5
            }
          }
        } else {
          s.perchIn -= physDt
          s.retargetIn -= physDt
          const distToTarget = Math.hypot(s.tx - s.x, s.ty - s.y)
          // Check occasional playful orbit (only 1 plush at a time, only when clearly on a side)
          if (!anyOrbiting && this.nextOrbitIn <= 0 && s.layer === 'front') {
            const env = lunaBodyEnvelope(s.y + frame.drop, frame.drop, frame.furniture)
            if (isClearOfSilhouette(s.x, s.y + frame.drop, s.visualScale, env)) {
              const side: -1 | 1 = s.x < 543 ? -1 : 1
              const roomX = side === 1 ? Math.min(maxX - s.x, s.x - (env.rightX + 126)) : Math.min(s.x - minX, (env.leftX - 126) - s.x)
              if (roomX >= 28) {
                const rx = clamp(roomX * 0.75, 26, 56)
                const ry = clamp(rx * 1.15, 32, 66)
                s.orbit = {
                  age: 0,
                  duration: 2.2 + this.random() * 0.6,
                  cx: clamp(s.x, minX + rx, maxX - rx),
                  cy: clamp(s.y, minY + ry, maxY - ry),
                  rx, ry,
                  dir: this.random() < 0.5 ? 1 : -1,
                }
                this.nextOrbitIn = 32 + this.random() * 20
                continue
              }
            }
          }

          if (s.perchIn <= 0) {
            const spec = i === 0 && frame.furniture ? APPROVED_PERCHES[frame.furniture] : undefined
            const fitsBounds = spec ? (spec.artX >= minX && spec.artX <= maxX) : false
            if (spec && fitsBounds) {
              s.perchKind = frame.furniture
              s.perchPhase = 'approach_side'
              s.perchLandAge = -1
              s.perchLeft = 4.5 + this.random() * 3.0
              s.perchFace = frame.furniture === 'chair' ? 'focus' : 'happy'
            } else {
              s.perchLeft = 2.5 + this.random() * 2.0
              s.perchFace = this.random() < 0.55 ? 'happy' : 'focus'
              const wp = this.pickWaypoint(i, bounds, frame.drop, true)
              s.tx = wp.x
              s.ty = wp.y
            }
          } else if (s.retargetIn <= 0 || distToTarget < 32) {
            const curSide: -1 | 1 = s.x < 543 ? -1 : 1
            // Prefer staying on same side (~72%) or planning a clean behind-pass (~28%)
            const wantCross = this.random() < 0.28
            const wp = this.pickWaypoint(i, bounds, frame.drop, false, wantCross ? (curSide === 1 ? -1 : 1) : curSide)
            if (wantCross && this.tryPlanBackPass(s, wp.x, wp.y, bounds, frame.drop, frame.furniture)) {
              // planned behind-pass
            } else {
              s.tx = wp.x
              s.ty = wp.y
              s.retargetIn = 4.5 + this.random() * 4.5
            }
          }
        }
      }

      // Critically-damped steering: calm on sides, brisker when gliding across front/back
      const dx = s.tx - s.x
      const dy = s.ty - s.y
      const dist = Math.hypot(dx, dy)
      const inBackGlide = s.backPass?.phase === 'gliding'
      const inFrontCross = !inBackGlide && !s.perchKind && Math.abs(s.x - 543) < 220
      const maxSpeed = inBackGlide ? 122
        : s.perchPhase === 'approach_side' ? 92
        : s.perchPhase === 'approach_target' ? 76
        : s.perchPhase === 'takeoff' ? 88
        : inFrontCross ? 112
        : s.perchLeft > 0 ? 32
        : 58 + (i % 3) * 6
      const desiredSpeed = dist > 1 ? Math.min(maxSpeed, dist * 1.25) : 0
      let desiredVx = dist > 1 ? (dx / dist) * desiredSpeed : 0
      let desiredVy = dist > 1 ? (dy / dist) * desiredSpeed : 0

      // Soft avoidance force field (disabled during behind-glide or furniture target approach/takeoff)
      if (!inBackGlide && !s.perchKind) {
        const f1 = ellipseAvoidance(s.x, s.y, 543, 315, 320, 275, 340)
        const f2 = ellipseAvoidance(s.x, s.y, 562, 685, 255 + r, 240 + r, 260)
        desiredVx += f1.fx + f2.fx
        desiredVy += f1.fy + f2.fy
      }
      if (this.penSpace > 0.01 && !s.perchKind) {
        const fp = ellipseAvoidance(s.x, s.y, 330, 560, 175 + r, 165 + r, 280 * ease(this.penSpace))
        desiredVx += fp.fx
        desiredVy += fp.fy
      }
      // Strong sibling separation >= 340 art px so multiple plushes avoid overlapping
      if (!s.perchKind && !inBackGlide) {
        for (const j of activeIndices) {
          if (j === i) continue
          const other = this.slots[j]
          const sx = s.x - other.x
          const sy = s.y - other.y
          const sd = Math.hypot(sx, sy)
          if (sd > 1e-3 && sd < 340) {
            const push = ((340 - sd) / 340) * 280
            desiredVx += (sx / sd) * push
            desiredVy += (sy / sd) * push
          }
        }
      }

      const totalSpeed = Math.hypot(desiredVx, desiredVy)
      const capSpeed = inBackGlide ? 132 : 118
      if (totalSpeed > capSpeed) {
        desiredVx = (desiredVx / totalSpeed) * capSpeed
        desiredVy = (desiredVy / totalSpeed) * capSpeed
      }

      const blend = 1 - Math.exp(-physDt * 2.6)
      s.vx = mix(s.vx, desiredVx, blend)
      s.vy = mix(s.vy, desiredVy, blend)
      s.x = clamp(s.x + s.vx * physDt, minX, maxX)
      s.y = clamp(s.y + s.vy * physDt, minY, maxY)

      // Hard front-layer face keepout shield: never fly across Luna's face!
      if (s.layer === 'front' && !s.perchKind && !s.backPass) {
        const pushed = pushOutsideEllipse(s.x, s.y, 543, 315, 295, 245)
        s.x = clamp(pushed.x, minX, maxX)
        s.y = clamp(pushed.y, minY, maxY)
      }
    }

    // Hard sibling non-overlap relaxation pass (>= 292 art px between free same-layer plushes)
    for (let a = 0; a < physicsIndices.length; a++) {
      const sA = this.slots[physicsIndices[a]]
      if (sA.tossed || sA.perchKind || sA.backPass) continue
      for (let b = a + 1; b < physicsIndices.length; b++) {
        const sB = this.slots[physicsIndices[b]]
        if (sB.tossed || sB.perchKind || sB.backPass || sA.layer !== sB.layer) continue
        const dx = sA.x - sB.x
        const dy = sA.y - sB.y
        const dist = Math.hypot(dx, dy)
        const minDist = 292
        if (dist > 1e-3 && dist < minDist) {
          const shift = (minDist - dist) * 0.5
          const ux = dx / dist
          const uy = dy / dist
          sA.x = clamp(sA.x + ux * shift, minX, maxX)
          sA.y = clamp(sA.y + uy * shift, minY, maxY)
          sB.x = clamp(sB.x - ux * shift, minX, maxX)
          sB.y = clamp(sB.y - uy * shift, minY, maxY)
        }
      }
    }

    for (const i of activeIndices) {
      const s = this.slots[i]
      if (s.tossed) continue
      if (s.hopAge >= 0) {
        s.hopAge += dt
        if (s.hopAge >= 0.85) s.hopAge = -1
      }
      const { period, phase, lift } = rhythms[i]
      const t = turn * s.age / period + phase
      const side = i === 1 ? -1 : 1
      const enter = ease(s.progress)
      const u = i === this.visitor ? unit(this.visitAge / 2.64) : 0
      const visit = Math.sin(u * Math.PI) ** 2 * (1 - ease(this.retreat))
      const hopU = s.hopAge >= 0 ? unit(s.hopAge / 0.85) : 0
      const hopLift = s.hopAge >= 0 ? -42 * Math.sin(hopU * Math.PI) : 0
      const hopSpinAngle = s.hopAge >= 0 ? Math.sin(hopU * Math.PI * 2) * 0.34 : 0
      const settledOnFurniture = !!(s.perchKind && s.perchPhase === 'settled')
      const bobY = settledOnFurniture
        ? (s.perchKind === 'write' ? 0 : 3.2 * Math.sin(t * 0.75))
        : lift * 0.68 * Math.sin(t) + 2.2 * Math.sin(.53 * t)
      const x = s.x
      const y = s.y + frame.drop + bobY + hopLift
      const velTilt = settledOnFurniture ? 0 : clamp(s.vx * 0.0013, -0.14, 0.14)
      const angle = settledOnFurniture
        ? (s.perchKind === 'write' ? 0.015 * Math.sin(t * 0.7) : 0.045 * Math.sin(t * 0.65))
        : velTilt + hopSpinAngle + .032 * Math.sin(.81 * t + phase) + side * (.08 * visit)

      // Smooth C1 Q-bouncy smoke enter/exit (cloud expands first -> plush pops out -> 0 end-jump)
      let popScale = 1
      let popSx = 1
      let popSy = 1
      let alpha = 1
      if (s.wanted && s.progress < 1) {
        if (s.progress < 0.24) {
          popScale = 0.01
          alpha = 0
        } else {
          const p = unit((s.progress - 0.24) / 0.76)
          // Smooth overshoot peaking at ~1.10 around p=0.68, settling cleanly to 1.00 at p=1.00
          const overshoot = Math.sin(p * Math.PI) * (1 - p) * 0.28
          popScale = ease(p) + overshoot
          popSx = 1 + 0.12 * Math.sin(p * Math.PI) * (1 - p)
          popSy = 1 - 0.08 * Math.sin(p * Math.PI) * (1 - p)
          alpha = ease(p * 2.2)
        }
      } else if (!s.wanted && s.progress < 1) {
        // Exit: first 33% (progress 1 -> 0.67) anticipation squash, then wrap into cloud
        if (s.progress > 0.67) {
          const q = unit((1 - s.progress) / 0.33)
          popSx = 1 + 0.12 * q
          popSy = 1 - 0.14 * q
          alpha = 1
        } else {
          const q = unit(s.progress / 0.67)
          popScale = Math.max(0.01, ease(q))
          popSx = mix(0.45, 1.08, q)
          popSy = mix(0.45, 0.88, q)
          alpha = ease(q * 1.3)
        }
      }

      // Soft plush landing squash-rebound when settling onto furniture
      if (settledOnFurniture && s.perchLandAge >= 0) {
        const lu = unit(s.perchLandAge / 0.34)
        const pulse = Math.sin(lu * Math.PI) * (1 - lu * 0.35)
        popSx *= 1 + 0.08 * pulse
        popSy *= 1 - 0.08 * pulse
      }

      const scale = s.visualScale * popScale
      const baseFace = expression(i, s.age, visit)
      const isPerching = s.perchPhase === 'settled' || s.perchLeft > 0
      const face: Face = s.hopAge >= 0 ? 'happy' : baseFace === 'blink' ? 'blink' : isPerching ? s.perchFace : baseFace
      slots.push({
        slot: i, x, y, angle, scale, sx: popSx, sy: popSy, alpha,
        face, exploring: visit > .001 || isPerching || !!s.orbit,
        layer: s.layer,
      })
    }
    this.lastCount = count
    const allowTag = frame.showTag ?? (count > 3)
    return { count, visible: slots.length, tag: allowTag && count > 3 ? '+' + (count - 3) : '', glance, slots, smokes: this.smokes }
  }

  // Only borrow the eyes, chin and mouth corners. Reading continues to own the
  // pen, work state, blink, word position and any ongoing speech.
  private look(dt: number, frame: Frame, p?: Pose) {
    if (!frame.allowGlance || frame.moving || !frame.working || p?.facePatch) this.target = undefined
    else if (frame.asahiGlance !== undefined) {
      this.target = frame.asahiGlance
      this.lookAge = 0
      this.lookExit = 0
      if (this.target) this.lastSide = this.target === 2 ? -1 : 1
    }
    if (this.target === undefined) return 0
    const t = this.lookAge += dt
    const leaving = this.target === 0
    const upper = this.target === 3
    if (this.target > frame.count || this.lookExit > 0) this.lookExit += dt / .18
    if (t >= 1.19 || this.lookExit >= 1) { this.target = undefined; return 0 }
    const fade = 1 - ease(this.lookExit)
    const amount = ease((t - .075) / .155) * ease((.82 - t) / .3) * fade
    const head = ease((t - .16) / .22) * ease((.99 - t) / .35) * fade
    const smile = ease((t - .24) / .24) * ease((1.19 - t) / .49) * fade
    if (p) {
      const gaze = amount * (leaving ? .46 : 1)
      p.gazeX = mix(p.gazeX, this.lastSide * .68, gaze)
      p.gazeY = mix(p.gazeY, upper ? .09 : this.target === 2 ? .38 : .65, gaze)
      p.reading = mix(p.reading ?? 0, upper ? .16 : .48, gaze)
      p.page = mix(p.page ?? 0, upper ? .12 : .44, gaze)
      p.tilt += this.lastSide * head * .118
      p.nod += head * ((upper ? -.27 : -.14) + .27 * Math.sin((t - .39) * 8))
      if (!leaving) p.smile = mix(p.smile, .56, smile)
    }
    return amount
  }
}

export async function loadAsahiSprites(manifest: AsahiManifest): Promise<Sprites> {
  const sprites = {} as Sprites
  await Promise.all((['focus', 'effort', 'happy', 'blink'] as const).map(async id => {
    const image = new Image()
    image.src = manifest.sprites[id]
    await image.decode()
    if (image.naturalWidth !== 512 || image.naturalHeight !== 512) throw Error('毛织朝日尺寸无效')
    sprites[id] = image
  }))
  await Promise.all((['dizzy', 'grab'] as const).map(async id => {
    const src = manifest.sprites[id]
    if (!src) return
    try {
      const image = new Image()
      image.src = src
      await image.decode()
      sprites[id] = image
    } catch {
      // Optional face sprite unavailable; fallback to effort when drawing.
    }
  }))
  return sprites
}

// The slip grows down and out from the lower-right corner, away from the
// bookmark and both hands. Leave room for the full arc at the frame edge.
function slip(c: CanvasRenderingContext2D, tag: string) {
  const width = Math.min(100, 70 + 16 * (tag.length - 2))
  c.translate(42 - (width - 70), 87 + (width > 70 ? 9 : 0))
  c.rotate(-Math.PI / 30)
  c.beginPath()
  c.roundRect(0, 0, width, 42, 5)
  c.fillStyle = '#fff4d8'
  c.fill()
  c.lineWidth = 2.8
  c.strokeStyle = '#976448'
  c.stroke()
  c.font = 'bold 34px "Segoe UI", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = '#70213a'
  c.fillText(tag, width / 2, 21, width - 7)
}

export async function loadAsahiFxImages(manifest: AsahiManifest): Promise<FxImages> {
  const out: FxImages = {}
  if (!manifest.fx) return out
  await Promise.all((['pop-cloud-main', 'pop-cloud-puff', 'star-soft'] as const).map(async id => {
    const src = manifest.fx?.[id]
    if (!src) return
    try {
      const image = new Image()
      image.src = src
      await image.decode()
      out[id] = image
    } catch { /* optional smoke FX */ }
  }))
  return out
}

export function drawAsahiSmokes(c: CanvasRenderingContext2D, fx: FxImages | undefined,
                                smokes: readonly SmokeParticle[], offset?: { x: number; y: number },
                                layer?: 'front' | 'back') {
  if (!smokes.length) return
  const ox = offset?.x ?? 0
  const oy = offset?.y ?? 0
  for (const p of smokes) {
    if (layer && p.layer !== layer) continue
    c.save()
    c.translate(p.x + ox, p.y + oy)
    c.rotate(p.rotation)
    c.globalAlpha = Math.max(0, p.alpha)
    const img = p.kind === 'main' ? fx?.['pop-cloud-main'] : p.kind === 'star' ? fx?.['star-soft'] : fx?.['pop-cloud-puff']
    if (img) {
      c.drawImage(img, -p.size / 2, -p.size / 2, p.size, p.size)
    } else {
      c.fillStyle = p.kind === 'star' ? 'rgba(255, 240, 178, 0.9)' : 'rgba(255, 250, 244, 0.85)'
      c.beginPath()
      c.arc(0, 0, p.size * 0.36, 0, turn)
      c.fill()
    }
    c.restore()
  }
}

function drawSlot(c: CanvasRenderingContext2D, sprites: Sprites, s: Helper,
                  w: number, h: number, tag: string, ox = 0, oy = 0) {
  c.save()
  c.translate(s.x + ox, s.y + oy)
  c.rotate(s.angle)
  c.scale(s.scale * (s.sx ?? 1), s.scale * (s.sy ?? 1))
  c.globalAlpha = s.alpha
  c.drawImage(sprites[s.face] ?? sprites.effort, -w / 2, -h / 2, w, h)
  if (s.slot === 2 && tag) slip(c, tag)
  c.restore()
}

export function drawAsahiLayer(c: CanvasRenderingContext2D, sprites: Sprites,
                               frame: ReturnType<AsahiTeam['step']>, layout: AsahiManifest['layout'],
                               layer: 'front' | 'back', offset?: { x: number; y: number }) {
  const [w, h] = layout.normalTileSize
  const ox = offset?.x ?? 0
  const oy = offset?.y ?? 0
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  for (const s of frame.slots) {
    if (s.layer !== layer) continue
    drawSlot(c, sprites, s, w, h, frame.tag, ox, oy)
  }
}

export function drawAsahi(c: CanvasRenderingContext2D, sprites: Sprites,
                          frame: ReturnType<AsahiTeam['step']>, layout: AsahiManifest['layout']) {
  const [w, h] = layout.normalTileSize
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  for (const s of frame.slots) {
    if (s.layer === 'back') drawSlot(c, sprites, s, w, h, frame.tag)
  }
  for (const s of frame.slots) {
    if (s.layer !== 'back') drawSlot(c, sprites, s, w, h, frame.tag)
  }
}

export function hitAsahi(frame: ReturnType<AsahiTeam['step']>, layout: AsahiManifest['layout'],
                         x: number, y: number, isOccluded?: (x: number, y: number) => boolean): Helper | undefined {
  const [w, h] = layout.normalTileSize
  const ordered = [
    ...frame.slots.filter(s => s.layer !== 'back').reverse(),
    ...frame.slots.filter(s => s.layer === 'back').reverse(),
  ]
  for (const s of ordered) {
    if (s.alpha < 0.25) continue
    if (s.layer === 'back' && isOccluded?.(x, y)) continue
    const rx = Math.max(40, w * s.scale * 0.44)
    const ry = Math.max(40, h * s.scale * 0.44)
    const nx = (x - s.x) / rx
    const ny = (y - s.y) / ry
    if (nx * nx + ny * ny <= 1) return s
  }
  return undefined
}
