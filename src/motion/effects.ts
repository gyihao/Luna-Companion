// SPDX-License-Identifier: MPL-2.0
// Sakurayashiki light effects powered by Codex's 10 hand-painted 256x256 PNGs.
// Way A: 3 independent switches (reactionEffects default ON, ambient sakuraPetals & softShimmer default OFF),
// 19-row emotion/action linkage matrix + approved 1B-FX-01 ambient density (18 petals, 5 soft glows, 4 stars),
// normal alpha compositing for dual dark/light legibility, and radius-aware dynamic exclusion zones.

export interface LightEffectsConfig {
  reactionEffects: boolean
  sakuraPetals: boolean
  softShimmer: boolean
}

export type EffectMood = 'calm' | 'warm' | 'bright' | 'sulking' | 'working'

export type PetalKey = 'petal-far' | 'petal-open' | 'petal-curl' | 'petal-edge' | 'petal-near'
export type GlowKey = 'glow-rose' | 'glow-honey' | 'glow-star'
export type FlowerKey = 'flower-sakura' | 'flower-tilt'
export type EffectSpriteKey = PetalKey | GlowKey | FlowerKey
export type EffectsManifest = Record<EffectSpriteKey, string>
export type EffectSprites = Record<EffectSpriteKey, CanvasImageSource>

export type ReactionEffectCue =
  | 'happy'
  | 'laugh'
  | 'cheer'
  | 'comfort'
  | 'pat'
  | 'reconcile'
  | 'smug'
  | 'shy'
  | 'tsundere_glance'
  | 'eureka'
  | 'thinking'
  | 'doubt'
  | 'helpless'
  | 'disdain'
  | 'sulking'
  | 'serious'
  | 'remind'
  | 'rub_eye'
  | 'listen'
  | 'aggrieved'
  | 'light_shock'
  | 'dot_shock'
  | 'idle'
  | 'scene_transition'

export const EFFECT_SPRITE_KEYS: readonly EffectSpriteKey[] = [
  'petal-far', 'petal-open', 'petal-curl', 'petal-edge', 'petal-near',
  'glow-rose', 'glow-honey', 'glow-star',
  'flower-sakura', 'flower-tilt',
] as const

export const ACTIVE_REACTION_CUES: readonly ReactionEffectCue[] = [
  'happy', 'laugh', 'cheer', 'comfort', 'pat', 'reconcile',
  'smug', 'shy', 'tsundere_glance', 'eureka', 'scene_transition',
] as const

export const BLANK_REACTION_CUES: readonly ReactionEffectCue[] = [
  'thinking', 'doubt', 'helpless', 'disdain', 'sulking', 'serious',
  'remind', 'rub_eye', 'listen', 'aggrieved', 'light_shock', 'dot_shock', 'idle',
] as const

export const MAX_PETALS = 18
export const MAX_GLOWS = 5
export const MAX_STARS = 4
export const MAX_SHIMMERS = MAX_GLOWS + MAX_STARS

const W = 1086
const DEG = Math.PI / 180
const unit = (v: number) => Math.max(0, Math.min(1, v))
const smooth = (v: number) => {
  const x = unit(v)
  return x * x * (3 - 2 * x)
}

function ellipseDist(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  return Math.hypot((x - cx) / rx, (y - cy) / ry)
}

export function spriteVisibleRadius(key: EffectSpriteKey, size: number): number {
  if (key === 'glow-star') return size * 0.34
  if (key === 'glow-rose' || key === 'glow-honey') return size * 0.36
  if (key === 'flower-sakura' || key === 'flower-tilt') return size * 0.44
  return size * 0.42
}

/** True when a sprite disk at (x, y) intersects protected face, eye, hand, gesture, or notebook zones. */
export function isProtectedPoint(
  x: number,
  y: number,
  drop = 0,
  activeGesture?: number,
  spriteRadius = 0,
  holding = false,
): boolean {
  const r = Math.max(0, spriteRadius)
  if (ellipseDist(x, y, 561, 286 + drop, 185 + r, 175 + r) < 1) return true
  if (ellipseDist(x, y, 562, 685 + drop, (holding ? 255 : 235) + r, (holding ? 240 : 230) + r) < 1) return true
  if (activeGesture === 0 || activeGesture === 1 || activeGesture === 6) {
    if (ellipseDist(x, y, 700, 505 + drop, 130 + r, 185 + r) < 1) return true
  } else if (activeGesture === 2) {
    if (ellipseDist(x, y, 665, 550 + drop, 125 + r, 195 + r) < 1) return true
  } else if (activeGesture === 3) {
    if (ellipseDist(x, y, 860, 660 + drop, 175 + r, 190 + r) < 1) return true
  } else if (activeGesture === 5) {
    if (ellipseDist(x, y, 420, 480 + drop, 115 + r, 225 + r) < 1) return true
  } else if (activeGesture === 7) {
    if (ellipseDist(x, y, 460, 515 + drop, 120 + r, 220 + r) < 1) return true
  } else if (activeGesture === 8) {
    if (ellipseDist(x, y, 815, 515 + drop, 130 + r, 225 + r) < 1) return true
  }
  return false
}

/** Smooth opacity multiplier: strictly 0 when sprite disk touches protected zones, 1 outside feather margin. */
export function safeZoneAlpha(
  x: number,
  y: number,
  drop = 0,
  activeGesture?: number,
  spriteRadius = 0,
  holding = false,
): number {
  const r = Math.max(0, spriteRadius)
  let d = Math.min(
    ellipseDist(x, y, 561, 286 + drop, 185 + r, 175 + r),
    ellipseDist(x, y, 562, 685 + drop, (holding ? 255 : 235) + r, (holding ? 240 : 230) + r),
  )
  if (activeGesture === 0 || activeGesture === 1 || activeGesture === 6) {
    d = Math.min(d, ellipseDist(x, y, 700, 505 + drop, 130 + r, 185 + r))
  } else if (activeGesture === 2) {
    d = Math.min(d, ellipseDist(x, y, 665, 550 + drop, 125 + r, 195 + r))
  } else if (activeGesture === 3) {
    d = Math.min(d, ellipseDist(x, y, 860, 660 + drop, 175 + r, 190 + r))
  } else if (activeGesture === 5) {
    d = Math.min(d, ellipseDist(x, y, 420, 480 + drop, 115 + r, 225 + r))
  } else if (activeGesture === 7) {
    d = Math.min(d, ellipseDist(x, y, 460, 515 + drop, 120 + r, 220 + r))
  } else if (activeGesture === 8) {
    d = Math.min(d, ellipseDist(x, y, 815, 515 + drop, 130 + r, 225 + r))
  }
  if (d <= 1) return 0
  return smooth((d - 1) / 0.24)
}

export function effectBottomLimit(height: number, drop = 0): number {
  if (drop > 0) return Math.min(height - 40, drop + 1410)
  return height > 1500 ? 1740 : height - 24
}

export async function loadEffectSprites(manifest: EffectsManifest): Promise<EffectSprites> {
  const entries = await Promise.all(
    EFFECT_SPRITE_KEYS.map(async (key) => {
      const img = new Image()
      img.src = manifest[key]
      await img.decode()
      if (img.naturalWidth !== 256 || img.naturalHeight !== 256) {
        throw Error('轻特效素材尺寸不符 ' + key)
      }
      return [key, img] as const
    }),
  )
  return Object.fromEntries(entries) as EffectSprites
}

interface PresetSlot<K extends EffectSpriteKey> {
  sprite: K
  x: number
  y: number
  size: number
  angleDeg: number
  alpha: number
}

// Exact approved 1B-FX-01 composition slots (18 petals, 5 glows, 4 stars).
const PRESET_PETALS: readonly PresetSlot<PetalKey>[] = [
  // 7 far petals (36-45 px)
  { sprite: 'petal-far', x: 1040, y: 455, size: 41, angleDeg: 12, alpha: 0.91 },
  { sprite: 'petal-far', x: 289, y: 84, size: 41, angleDeg: 65, alpha: 0.89 },
  { sprite: 'petal-far', x: 214, y: 752, size: 36, angleDeg: 20, alpha: 0.91 },
  { sprite: 'petal-far', x: 816, y: 286, size: 40, angleDeg: 135, alpha: 0.94 },
  { sprite: 'petal-far', x: 755, y: 1054, size: 39, angleDeg: 129, alpha: 0.79 },
  { sprite: 'petal-far', x: 989, y: 1002, size: 37, angleDeg: 4, alpha: 0.92 },
  { sprite: 'petal-far', x: 162, y: 1312, size: 45, angleDeg: 72, alpha: 0.94 },
  // 3 mid open petals (65-84 px)
  { sprite: 'petal-open', x: 119, y: 211, size: 78, angleDeg: -24, alpha: 0.99 },
  { sprite: 'petal-open', x: 247, y: 1107, size: 65, angleDeg: 115, alpha: 0.91 },
  { sprite: 'petal-open', x: 923, y: 185, size: 84, angleDeg: 106, alpha: 0.98 },
  // 3 mid curled petals (60-85 px)
  { sprite: 'petal-curl', x: 236, y: 332, size: 60, angleDeg: -5, alpha: 0.93 },
  { sprite: 'petal-curl', x: 85, y: 886, size: 85, angleDeg: -12, alpha: 0.96 },
  { sprite: 'petal-curl', x: 947, y: 807, size: 82, angleDeg: 18, alpha: 0.96 },
  // 3 mid edge petals (55-84 px)
  { sprite: 'petal-edge', x: 189, y: 602, size: 72, angleDeg: 90, alpha: 0.99 },
  { sprite: 'petal-edge', x: 857, y: 1260, size: 55, angleDeg: 20, alpha: 0.98 },
  { sprite: 'petal-edge', x: 88, y: 1182, size: 84, angleDeg: 125, alpha: 0.97 },
  // 2 near foreground bokeh petals (~146 px)
  { sprite: 'petal-near', x: 996, y: 1150, size: 146, angleDeg: 52, alpha: 0.91 },
  { sprite: 'petal-near', x: 99, y: 489, size: 147, angleDeg: -8, alpha: 0.91 },
]

const PRESET_GLOWS: readonly PresetSlot<'glow-rose' | 'glow-honey'>[] = [
  { sprite: 'glow-rose', x: 178, y: 263, size: 171, angleDeg: 23, alpha: 0.71 },
  { sprite: 'glow-rose', x: 140, y: 1072, size: 215, angleDeg: 63, alpha: 0.52 },
  { sprite: 'glow-rose', x: 964, y: 862, size: 201, angleDeg: -33, alpha: 0.65 },
  { sprite: 'glow-honey', x: 91, y: 747, size: 141, angleDeg: -21, alpha: 0.70 },
  { sprite: 'glow-honey', x: 949, y: 293, size: 140, angleDeg: 11, alpha: 0.63 },
]

const PRESET_STARS: readonly PresetSlot<'glow-star'>[] = [
  { sprite: 'glow-star', x: 110, y: 333, size: 66, angleDeg: 10, alpha: 0.93 },
  { sprite: 'glow-star', x: 222, y: 985, size: 87, angleDeg: 15, alpha: 0.98 },
  { sprite: 'glow-star', x: 812, y: 95, size: 61, angleDeg: -4, alpha: 0.94 },
  { sprite: 'glow-star', x: 904, y: 912, size: 82, angleDeg: -10, alpha: 0.97 },
]

interface BurstSlot {
  sprite: EffectSpriteKey
  x: number
  y: number
  size: number
  angleDeg: number
  alpha: number
  delay?: number
  driftX?: number
  driftY?: number
  spinDeg?: number
}

interface BurstSpec {
  duration: number
  slots: readonly BurstSlot[]
}

// Way A emotion/action linkage matrix (10 active cues; 13 blank cues intentionally omitted).
// The 4 highlight scenes (reconcile, laugh, cheer, comfort) follow Codex's approved 1B-FX-02 coordinates.
export const REACTION_EFFECT_SPECS: Partial<Record<ReactionEffectCue, BurstSpec>> = {
  reconcile: {
    duration: 2.8,
    slots: [
      { sprite: 'glow-rose', x: 177, y: 270, size: 187, angleDeg: 0, alpha: 0.70, driftY: -10 },
      { sprite: 'glow-honey', x: 930, y: 438, size: 173, angleDeg: 0, alpha: 0.78, delay: 0.12, driftY: -8 },
      { sprite: 'petal-far', x: 796, y: 94, size: 45, angleDeg: 36, alpha: 1.0, delay: 0.08, driftX: -14, driftY: 46, spinDeg: 16 },
      { sprite: 'petal-open', x: 94, y: 443, size: 78, angleDeg: 27, alpha: 1.0, delay: 0.04, driftX: 16, driftY: 56, spinDeg: -18 },
      { sprite: 'petal-edge', x: 886, y: 510, size: 77, angleDeg: -26, alpha: 1.0, delay: 0.14, driftX: -16, driftY: 52, spinDeg: 20 },
      { sprite: 'petal-near', x: 975, y: 734, size: 131, angleDeg: 12, alpha: 0.80, delay: 0.18, driftX: -18, driftY: 64, spinDeg: 12 },
      { sprite: 'flower-sakura', x: 205, y: 168, size: 116, angleDeg: 8, alpha: 1.0, driftY: -46, spinDeg: -6 },
      { sprite: 'flower-tilt', x: 929, y: 348, size: 88, angleDeg: -13, alpha: 1.0, delay: 0.20, driftY: -42, spinDeg: 7 },
    ],
  },
  laugh: {
    duration: 1.8,
    slots: [
      { sprite: 'glow-rose', x: 168, y: 330, size: 183, angleDeg: 0, alpha: 0.71, driftY: -8 },
      { sprite: 'petal-curl', x: 98, y: 455, size: 81, angleDeg: 18, alpha: 1.0, delay: 0.06, driftX: 12, driftY: 42, spinDeg: -15 },
      { sprite: 'petal-open', x: 929, y: 379, size: 64, angleDeg: 75, alpha: 0.96, delay: 0.14, driftX: -10, driftY: 38, spinDeg: 14 },
      { sprite: 'flower-sakura', x: 171, y: 303, size: 111, angleDeg: -21, alpha: 1.0, driftY: -42, spinDeg: -5 },
      { sprite: 'flower-tilt', x: 865, y: 119, size: 81, angleDeg: 17, alpha: 1.0, delay: 0.18, driftY: -36, spinDeg: 6 },
    ],
  },
  cheer: {
    duration: 1.6,
    slots: [
      { sprite: 'glow-honey', x: 917, y: 323, size: 169, angleDeg: 0, alpha: 0.75, driftY: -6 },
      { sprite: 'petal-open', x: 174, y: 345, size: 80, angleDeg: -12, alpha: 0.95, delay: 0.05, driftX: 12, driftY: 38, spinDeg: -14 },
      { sprite: 'petal-edge', x: 994, y: 161, size: 71, angleDeg: 116, alpha: 1.0, delay: 0.10, driftX: -10, driftY: 36, spinDeg: 16 },
      { sprite: 'glow-star', x: 868, y: 244, size: 67, angleDeg: 6, alpha: 0.97, driftY: -4 },
      { sprite: 'glow-star', x: 950, y: 366, size: 85, angleDeg: -5, alpha: 1.0, delay: 0.14, driftY: -6 },
    ],
  },
  comfort: {
    duration: 2.5,
    slots: [
      { sprite: 'glow-honey', x: 176, y: 421, size: 180, angleDeg: 0, alpha: 0.86, driftY: -10 },
      { sprite: 'glow-honey', x: 931, y: 348, size: 172, angleDeg: 0, alpha: 0.84, delay: 0.16, driftY: -10 },
      { sprite: 'petal-curl', x: 203, y: 372, size: 74, angleDeg: 7, alpha: 0.96, delay: 0.10, driftX: 10, driftY: 44, spinDeg: -12 },
      { sprite: 'petal-open', x: 916, y: 275, size: 72, angleDeg: 84, alpha: 0.94, delay: 0.22, driftX: -10, driftY: 44, spinDeg: 12 },
    ],
  },
  happy: {
    duration: 2.2,
    slots: [
      { sprite: 'glow-rose', x: 184, y: 292, size: 176, angleDeg: 0, alpha: 0.70, driftY: -8 },
      { sprite: 'petal-open', x: 112, y: 416, size: 74, angleDeg: 22, alpha: 0.96, delay: 0.06, driftX: 14, driftY: 48, spinDeg: -16 },
      { sprite: 'petal-curl', x: 924, y: 364, size: 70, angleDeg: -18, alpha: 0.95, delay: 0.12, driftX: -12, driftY: 44, spinDeg: 15 },
      { sprite: 'petal-far', x: 830, y: 124, size: 42, angleDeg: 40, alpha: 0.92, delay: 0.18, driftX: -10, driftY: 36, spinDeg: 12 },
      { sprite: 'flower-sakura', x: 196, y: 214, size: 108, angleDeg: -12, alpha: 0.98, driftY: -44, spinDeg: -6 },
      { sprite: 'flower-tilt', x: 904, y: 256, size: 80, angleDeg: 15, alpha: 0.96, delay: 0.20, driftY: -38, spinDeg: 6 },
    ],
  },
  pat: {
    duration: 1.8,
    slots: [
      { sprite: 'glow-rose', x: 192, y: 278, size: 162, angleDeg: 0, alpha: 0.66, driftY: -8 },
      { sprite: 'petal-open', x: 132, y: 368, size: 68, angleDeg: 14, alpha: 0.94, delay: 0.06, driftX: 12, driftY: 40, spinDeg: -14 },
      { sprite: 'petal-far', x: 892, y: 236, size: 42, angleDeg: -22, alpha: 0.90, delay: 0.16, driftX: -10, driftY: 34, spinDeg: 12 },
    ],
  },
  smug: {
    duration: 1.2,
    slots: [
      { sprite: 'glow-star', x: 874, y: 174, size: 78, angleDeg: 8, alpha: 0.98, driftY: -4 },
      { sprite: 'glow-star', x: 938, y: 252, size: 58, angleDeg: -10, alpha: 0.94, delay: 0.14, driftY: -4 },
    ],
  },
  shy: {
    duration: 2.0,
    slots: [
      { sprite: 'glow-rose', x: 180, y: 306, size: 168, angleDeg: 0, alpha: 0.64, driftY: -8 },
      { sprite: 'petal-curl', x: 118, y: 396, size: 72, angleDeg: 16, alpha: 0.94, delay: 0.06, driftX: 12, driftY: 42, spinDeg: -14 },
      { sprite: 'petal-open', x: 912, y: 334, size: 66, angleDeg: 64, alpha: 0.92, delay: 0.14, driftX: -10, driftY: 40, spinDeg: 14 },
      { sprite: 'petal-far', x: 242, y: 150, size: 40, angleDeg: 32, alpha: 0.88, delay: 0.22, driftX: 8, driftY: 34, spinDeg: -10 },
    ],
  },
  tsundere_glance: {
    duration: 1.8,
    slots: [
      { sprite: 'glow-rose', x: 182, y: 312, size: 152, angleDeg: 0, alpha: 0.50, delay: 0.18, driftY: -6 },
      { sprite: 'petal-curl', x: 118, y: 382, size: 66, angleDeg: 14, alpha: 0.90, delay: 0.22, driftX: 10, driftY: 38, spinDeg: -14 },
      { sprite: 'petal-curl', x: 924, y: 344, size: 62, angleDeg: -22, alpha: 0.88, delay: 0.30, driftX: -10, driftY: 36, spinDeg: 12 },
    ],
  },
  eureka: {
    duration: 1.0,
    slots: [
      { sprite: 'glow-star', x: 870, y: 168, size: 80, angleDeg: 6, alpha: 0.98, driftY: -4 },
      { sprite: 'glow-star', x: 928, y: 236, size: 56, angleDeg: -8, alpha: 0.94, delay: 0.12, driftY: -4 },
    ],
  },
  scene_transition: {
    duration: 0.85,
    slots: [
      { sprite: 'glow-rose', x: 186, y: 296, size: 148, angleDeg: 0, alpha: 0.42, driftY: -6 },
      { sprite: 'petal-open', x: 142, y: 360, size: 58, angleDeg: 18, alpha: 0.78, delay: 0.04, driftX: 12, driftY: 32, spinDeg: -14 },
      { sprite: 'petal-curl', x: 912, y: 322, size: 54, angleDeg: -20, alpha: 0.76, delay: 0.08, driftX: -12, driftY: 30, spinDeg: 14 },
      { sprite: 'petal-far', x: 836, y: 148, size: 38, angleDeg: 32, alpha: 0.72, delay: 0.12, driftX: -8, driftY: 26, spinDeg: 10 },
    ],
  },
}

interface BurstParticle {
  cue: ReactionEffectCue
  sprite: EffectSpriteKey
  anchorX: number
  anchorY: number
  x: number
  y: number
  size: number
  angle: number
  baseAngle: number
  spin: number
  driftX: number
  driftY: number
  alpha: number
  delay: number
  age: number
  life: number
  fadingOut: boolean
}

interface Petal {
  active: boolean
  sprite: PetalKey
  anchorX: number
  x: number
  y: number
  vy: number
  size: number
  angle: number
  spin: number
  swayAmp: number
  swayFreq: number
  swayPhase: number
  age: number
  life: number
  alpha: number
}

interface GlowOrb {
  active: boolean
  sprite: 'glow-rose' | 'glow-honey'
  anchorX: number
  anchorY: number
  x: number
  y: number
  size: number
  angle: number
  phase: number
  period: number
  driftX: number
  driftY: number
  baseAlpha: number
}

interface StarGlint {
  active: boolean
  anchorX: number
  anchorY: number
  x: number
  y: number
  size: number
  angle: number
  age: number
  life: number
  baseAlpha: number
}

export class LightEffects {
  private seed: number
  private config: LightEffectsConfig = { reactionEffects: true, sakuraPetals: false, softShimmer: false }
  private petals: Petal[]
  private glows: GlowOrb[]
  private stars: StarGlint[]
  private bursts: BurstParticle[] = []
  private lastBurstKey = ''
  private lastBurstAt = -10
  private clock = 0
  private maxOccupiedFaceAlpha = 0

  constructor(seed = 20261228, config?: Partial<LightEffectsConfig>) {
    this.seed = seed >>> 0
    if (config) this.config = { ...this.config, ...config }
    this.petals = PRESET_PETALS.map((slot) => ({
      active: false,
      sprite: slot.sprite,
      anchorX: slot.x,
      x: slot.x,
      y: slot.y,
      vy: 60,
      size: slot.size,
      angle: slot.angleDeg * DEG,
      spin: 0.4,
      swayAmp: 20,
      swayFreq: 1,
      swayPhase: 0,
      age: 0,
      life: 12,
      alpha: slot.alpha,
    }))
    this.glows = PRESET_GLOWS.map((slot) => ({
      active: false,
      sprite: slot.sprite,
      anchorX: slot.x,
      anchorY: slot.y,
      x: slot.x,
      y: slot.y,
      size: slot.size,
      angle: slot.angleDeg * DEG,
      phase: 0,
      period: 4,
      driftX: 14,
      driftY: 10,
      baseAlpha: slot.alpha,
    }))
    this.stars = PRESET_STARS.map((slot) => ({
      active: false,
      anchorX: slot.x,
      anchorY: slot.y,
      x: slot.x,
      y: slot.y,
      size: slot.size,
      angle: slot.angleDeg * DEG,
      age: 0,
      life: 2.2,
      baseAlpha: slot.alpha,
    }))
  }

  private rand(): number {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  getConfig(): LightEffectsConfig {
    return { ...this.config }
  }

  setConfig(next: Partial<LightEffectsConfig>): void {
    const updated = { ...this.config, ...next }
    if (!updated.reactionEffects) {
      this.bursts.length = 0
      this.lastBurstKey = ''
    }
    if (!updated.sakuraPetals) {
      for (const p of this.petals) p.active = false
    }
    if (!updated.softShimmer) {
      for (const g of this.glows) g.active = false
      for (const s of this.stars) s.active = false
    }
    this.config = updated
  }

  reset(): void {
    for (const p of this.petals) p.active = false
    for (const g of this.glows) g.active = false
    for (const s of this.stars) s.active = false
    this.bursts.length = 0
    this.lastBurstKey = ''
    this.maxOccupiedFaceAlpha = 0
  }

  get enabled(): boolean {
    return this.config.reactionEffects || this.config.sakuraPetals || this.config.softShimmer
  }

  get hasAmbient(): boolean {
    return this.config.sakuraPetals || this.config.softShimmer
  }

  get hasActiveWork(): boolean {
    return this.hasAmbient || this.bursts.length > 0
  }

  /** Trigger a one-shot Way A emotion/action burst. Blank cues or disabled switch return false. */
  triggerReaction(
    cue: ReactionEffectCue,
    drop = 0,
    activeGesture?: number,
    holding = false,
    dedupeKey?: string,
  ): boolean {
    if (!this.config.reactionEffects) return false
    const spec = REACTION_EFFECT_SPECS[cue]
    if (!spec) return false
    const key = dedupeKey ?? cue
    if (key === this.lastBurstKey && this.clock - this.lastBurstAt < 0.35) return false
    this.lastBurstKey = key
    this.lastBurstAt = this.clock
    // Smoothly fade any prior burst so overlapping triggers never pile up.
    this.fadeBursts()
    let spawned = 0
    for (const slot of spec.slots) {
      const visR = spriteVisibleRadius(slot.sprite, slot.size)
      let x = slot.x
      const y = slot.y + drop
      if (isProtectedPoint(x, y, drop, activeGesture, visR, holding)) {
        const dir = x < W * 0.5 ? -1 : 1
        const nudged = Math.max(56, Math.min(W - 56, x + dir * 56))
        if (isProtectedPoint(nudged, y, drop, activeGesture, visR, holding)) continue
        x = nudged
      }
      const delay = slot.delay ?? 0
      const life = Math.max(0.65, spec.duration - delay)
      this.bursts.push({
        cue,
        sprite: slot.sprite,
        anchorX: x,
        anchorY: y,
        x,
        y,
        size: slot.size,
        angle: slot.angleDeg * DEG,
        baseAngle: slot.angleDeg * DEG,
        spin: ((slot.spinDeg ?? 0) * DEG) / life,
        driftX: slot.driftX ?? 0,
        driftY: slot.driftY ?? 0,
        alpha: slot.alpha,
        delay,
        age: -delay,
        life,
        fadingOut: false,
      })
      spawned++
    }
    return spawned > 0
  }

  /** Gracefully fade out active one-shot bursts on interruption or hiding. */
  fadeBursts(): void {
    for (const b of this.bursts) {
      if (b.age < 0) {
        b.age = b.life
      } else if (!b.fadingOut) {
        b.fadingOut = true
        b.life = Math.min(b.life, b.age + 0.28)
      }
    }
  }

  private tierMotion(sprite: PetalKey) {
    if (sprite === 'petal-far') {
      return {
        vy: 32 + this.rand() * 16,
        swayAmp: 10 + this.rand() * 5,
        swayFreq: 0.72 + this.rand() * 0.35,
        spin: (this.rand() < 0.5 ? -1 : 1) * (0.24 + this.rand() * 0.24),
      }
    }
    if (sprite === 'petal-near') {
      return {
        vy: 90 + this.rand() * 30,
        swayAmp: 18 + this.rand() * 10,
        swayFreq: 0.65 + this.rand() * 0.28,
        spin: (this.rand() < 0.5 ? -1 : 1) * (0.28 + this.rand() * 0.28),
      }
    }
    return {
      vy: 55 + this.rand() * 30,
      swayAmp: 20 + this.rand() * 18,
      swayFreq: 0.8 + this.rand() * 0.45,
      spin: (this.rand() < 0.5 ? -1 : 1) * (0.42 + this.rand() * 0.46),
    }
  }

  private recyclePetal(p: Petal, idx: number, height: number, drop: number): void {
    const preset = PRESET_PETALS[idx]
    const m = this.tierMotion(preset.sprite)
    const bottom = effectBottomLimit(height, drop)
    const rightSide = preset.x > W * 0.5
    const laneJitter = (this.rand() - 0.5) * (preset.sprite === 'petal-near' ? 44 : 84)
    const minX = rightSide ? 760 : 54
    const maxX = rightSide ? W - 46 : 310
    p.active = true
    p.sprite = preset.sprite
    p.anchorX = Math.max(minX, Math.min(maxX, preset.x + laneJitter))
    p.x = p.anchorX
    p.y = drop + 18 + this.rand() * 110
    p.vy = m.vy
    p.size = preset.size * (0.94 + this.rand() * 0.12)
    p.angle = preset.angleDeg * DEG + (this.rand() - 0.5) * 0.7
    p.spin = m.spin
    p.swayAmp = m.swayAmp
    p.swayFreq = m.swayFreq
    p.swayPhase = this.rand() * Math.PI * 2
    p.age = 0
    p.life = Math.max(4.5, (bottom - p.y) / p.vy + 0.6)
    p.alpha = preset.alpha
  }

  private recycleStar(s: StarGlint, idx: number, drop: number, activeGesture?: number, holding = false): void {
    const preset = PRESET_STARS[idx]
    const visR = spriteVisibleRadius('glow-star', preset.size)
    let x = preset.x
    let y = preset.y + drop
    for (let attempt = 0; attempt < 6; attempt++) {
      const cx = Math.max(58, Math.min(W - 58, preset.x + (this.rand() - 0.5) * 68))
      const cy = Math.max(drop + 62, Math.min(drop + 1280, preset.y + drop + (this.rand() - 0.5) * 76))
      if (!isProtectedPoint(cx, cy, drop, activeGesture, visR, holding)) {
        x = cx
        y = cy
        break
      }
    }
    s.active = true
    s.anchorX = x
    s.anchorY = y
    s.x = x
    s.y = y
    s.size = preset.size * (0.92 + this.rand() * 0.16)
    s.angle = preset.angleDeg * DEG + (this.rand() - 0.5) * 0.25
    s.life = 1.6 + this.rand() * 1.2
    s.age = 0
    s.baseAlpha = preset.alpha
  }

  /** Populate natural mid-flight particles matching 1B-FX-01 composition immediately. */
  prime(height: number, drop = 0, _mood: EffectMood = 'calm', _activeGesture?: number, _holding = false): void {
    this.reset()
    if (!this.enabled) return
    const bottom = effectBottomLimit(height, drop)

    if (this.config.sakuraPetals) {
      for (let i = 0; i < PRESET_PETALS.length; i++) {
        const preset = PRESET_PETALS[i]
        const p = this.petals[i]
        const m = this.tierMotion(preset.sprite)
        p.active = true
        p.sprite = preset.sprite
        p.anchorX = preset.x
        p.x = preset.x
        p.y = Math.min(bottom - 28, preset.y + drop)
        p.vy = m.vy
        p.size = preset.size
        p.angle = preset.angleDeg * DEG
        p.spin = m.spin
        p.swayAmp = m.swayAmp
        p.swayFreq = m.swayFreq
        p.swayPhase = i * 0.9
        p.life = Math.max(6, (bottom - drop) / m.vy + 1.5)
        p.age = Math.min(p.life * 0.5, 1.4 + (i % 5) * 0.35)
        p.alpha = preset.alpha
      }
    }

    if (this.config.softShimmer) {
      for (let i = 0; i < PRESET_GLOWS.length; i++) {
        const preset = PRESET_GLOWS[i]
        const g = this.glows[i]
        g.active = true
        g.sprite = preset.sprite
        g.anchorX = preset.x
        g.anchorY = preset.y + drop
        g.x = g.anchorX
        g.y = g.anchorY
        g.size = preset.size
        g.angle = preset.angleDeg * DEG
        g.period = 3.2 + (i % 3) * 0.75 + this.rand() * 0.45
        g.phase = i * 1.15
        g.driftX = 10 + (i % 2) * 5
        g.driftY = 8 + (i % 3) * 3
        g.baseAlpha = preset.alpha
      }
      for (let i = 0; i < PRESET_STARS.length; i++) {
        const preset = PRESET_STARS[i]
        const s = this.stars[i]
        s.active = true
        s.anchorX = preset.x
        s.anchorY = preset.y + drop
        s.x = s.anchorX
        s.y = s.anchorY
        s.size = preset.size
        s.angle = preset.angleDeg * DEG
        s.life = 1.8 + (i % 3) * 0.38
        // Stagger mid-twinkle so all 4 stars are gracefully visible right away
        s.age = s.life * (0.34 + i * 0.08)
        s.baseAlpha = preset.alpha
      }
    }
  }

  /** Subtle twinkle accent on bright/warm moments (no extra particles above cap). */
  pulse(mood: EffectMood, drop = 0, activeGesture?: number, holding = false): void {
    if (!this.config.softShimmer || mood === 'sulking') return
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i]
      if (!s.active || s.age > s.life * 0.75) {
        this.recycleStar(s, i, drop, activeGesture, holding)
        s.age = s.life * 0.22
        break
      }
    }
  }

  step(
    dt: number,
    height: number,
    drop = 0,
    mood: EffectMood = 'calm',
    activeGesture?: number,
    holding = false,
  ): void {
    if (!this.enabled || !Number.isFinite(dt) || dt <= 0) return
    const h = Math.min(dt, 0.1)
    this.clock += h
    const bottom = effectBottomLimit(height, drop)

    if (this.config.sakuraPetals) {
      if (!this.petals.some((p) => p.active)) {
        this.prime(height, drop, mood, activeGesture, holding)
      }
      for (let i = 0; i < this.petals.length; i++) {
        const p = this.petals[i]
        if (!p.active) {
          this.recyclePetal(p, i, height, drop)
          continue
        }
        p.age += h
        p.y += p.vy * h
        p.x = p.anchorX + Math.sin(p.age * p.swayFreq + p.swayPhase) * p.swayAmp
        p.angle += p.spin * h
        if (p.y > bottom + 12 || p.age >= p.life) {
          this.recyclePetal(p, i, height, drop)
        }
      }
    }

    if (this.config.softShimmer) {
      if (!this.glows.some((g) => g.active)) {
        this.prime(height, drop, mood, activeGesture, holding)
      }
      for (let i = 0; i < this.glows.length; i++) {
        const g = this.glows[i]
        const preset = PRESET_GLOWS[i]
        g.active = true
        g.anchorY = preset.y + drop
        g.phase += (Math.PI * 2 * h) / g.period
        g.x = g.anchorX + Math.sin(g.phase * 0.55 + i) * g.driftX
        g.y = g.anchorY + Math.cos(g.phase * 0.45 + i * 0.7) * g.driftY
      }
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i]
        if (!s.active) {
          this.recycleStar(s, i, drop, activeGesture, holding)
          continue
        }
        s.age += h
        if (s.age >= s.life) {
          this.recycleStar(s, i, drop, activeGesture, holding)
        }
      }
    }

    if (this.bursts.length) {
      for (let i = this.bursts.length - 1; i >= 0; i--) {
        const b = this.bursts[i]
        b.age += h
        if (b.age >= b.life) {
          this.bursts.splice(i, 1)
          continue
        }
        if (b.age < 0) continue
        const t = unit(b.age / b.life)
        const ease = smooth(t)
        b.x = b.anchorX + b.driftX * ease
        b.y = b.anchorY + b.driftY * ease
        b.angle = b.baseAngle + b.spin * b.age
      }
    }
  }

  draw(
    ctx: CanvasRenderingContext2D,
    sprites: EffectSprites | undefined,
    height: number,
    drop = 0,
    activeGesture?: number,
    holding = false,
  ): void {
    ctx.clearRect(0, 0, W, height)
    if (!this.enabled || !sprites) return

    const bottom = effectBottomLimit(height, drop)
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const drawSprite = (
      key: EffectSpriteKey,
      x: number,
      y: number,
      size: number,
      angle: number,
      alpha: number,
    ) => {
      const visR = spriteVisibleRadius(key, size)
      const safe = safeZoneAlpha(x, y, drop, activeGesture, visR, holding)
      if (isProtectedPoint(x, y, drop, activeGesture, visR, holding)) {
        this.maxOccupiedFaceAlpha = Math.max(this.maxOccupiedFaceAlpha, safe)
      }
      const bottomFade = smooth((bottom - y) / 110)
      const finalAlpha = alpha * safe * bottomFade
      if (finalAlpha <= 0.004) return
      const img = sprites[key]
      if (!img) return
      ctx.save()
      ctx.globalAlpha = finalAlpha
      ctx.translate(x, y)
      if (angle) ctx.rotate(angle)
      ctx.drawImage(img, -size * 0.5, -size * 0.5, size, size)
      ctx.restore()
    }

    const ambientDim = this.bursts.length > 0 ? 0.55 : 1

    // 1. Ambient petals in strict depth order: far -> mid -> near
    if (this.config.sakuraPetals) {
      const drawTier = (filter: (k: PetalKey) => boolean) => {
        for (const p of this.petals) {
          if (!p.active || !filter(p.sprite)) continue
          const env = smooth(p.age / 0.45) * smooth((p.life - p.age) / 0.7)
          drawSprite(p.sprite, p.x, p.y, p.size, p.angle, p.alpha * env * ambientDim)
        }
      }
      drawTier((k) => k === 'petal-far')
      drawTier((k) => k === 'petal-open' || k === 'petal-curl' || k === 'petal-edge')
      drawTier((k) => k === 'petal-near')
    }

    // 2. Ambient soft bokeh glows (rose & honey) & four-point star glints
    if (this.config.softShimmer) {
      for (const g of this.glows) {
        if (!g.active) continue
        const breathe = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(g.phase))
        drawSprite(g.sprite, g.x, g.y, g.size, g.angle, g.baseAlpha * breathe * ambientDim)
      }
      for (const s of this.stars) {
        if (!s.active) continue
        const env = smooth(s.age / (s.life * 0.28)) * smooth((s.life - s.age) / (s.life * 0.34))
        const pulseScale = 0.88 + 0.14 * env
        drawSprite('glow-star', s.x, s.y, s.size * pulseScale, s.angle, s.baseAlpha * env * ambientDim)
      }
    }

    // 3. Way A one-shot reaction bursts: glows -> petals -> flowers -> stars
    if (this.bursts.length) {
      const drawBurstLayer = (match: (k: EffectSpriteKey) => boolean) => {
        for (const b of this.bursts) {
          if (b.age < 0 || !match(b.sprite)) continue
          const isFlower = b.sprite === 'flower-sakura' || b.sprite === 'flower-tilt'
          const isStar = b.sprite === 'glow-star'
          const fadeIn = isFlower ? 0.20 : isStar ? 0.16 : 0.24
          const fadeOut = isFlower ? 0.60 : isStar ? 0.34 : 0.50
          const env = smooth(b.age / fadeIn) * smooth((b.life - b.age) / fadeOut)
          const scale = isStar ? 0.90 + 0.12 * env : isFlower ? 0.94 + 0.06 * smooth(b.age / 0.24) : 1
          drawSprite(b.sprite, b.x, b.y, b.size * scale, b.angle, b.alpha * env)
        }
      }
      drawBurstLayer((k) => k === 'glow-rose' || k === 'glow-honey')
      drawBurstLayer((k) => k.startsWith('petal-'))
      drawBurstLayer((k) => k === 'flower-sakura' || k === 'flower-tilt')
      drawBurstLayer((k) => k === 'glow-star')
    }

    ctx.restore()
  }

  stats() {
    const petals = this.petals.filter((p) => p.active).length
    const glows = this.glows.filter((g) => g.active).length
    const stars = this.stars.filter((s) => s.active).length
    const bursts = this.bursts.filter((b) => b.age >= 0).length
    return {
      petals,
      glows,
      stars,
      shimmers: glows + stars,
      bursts,
      maxOccupiedFaceAlpha: this.maxOccupiedFaceAlpha,
    }
  }
}
