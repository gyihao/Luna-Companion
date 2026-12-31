// SPDX-License-Identifier: MPL-2.0
import type { Pose } from '../behavior'

export type FoldVariant = 'smug' | 'pout' | 'resigned' | 'serious' | 'dislike' | 'dot_shock' | 'aggrieved'
export type ChinVariant = 'ponder' | 'skeptical' | 'eureka'
export type PalmVariant = 'cheer' | 'comfort'
export type ReactionVariant = FoldVariant | ChinVariant | PalmVariant

export interface VariantSpec {
  id: 2 | 3 | 4
  variant: ReactionVariant
  label: string
  note: string
  ref: string
  keyU: number
  altU?: number
}

export const REACTION_VARIANTS: readonly VariantSpec[] = [
  // 05 抱臂五变体
  { id: 4, variant: 'smug', label: '抱臂·得意', note: '扬颌半敛眼尾微挑，小开口自信轻笑。', ref: '', keyU: 0.44 },
  { id: 4, variant: 'pout', label: '抱臂·赌气', note: '倒八压眉全开圆眼，先偏头别开视线再偷偷看回来。', ref: '', keyU: 0.34, altU: 0.68 },
  { id: 4, variant: 'resigned', label: '抱臂·无奈', note: '八字柔困眉，轻垂上眼睑睁眼直视，落肩轻叹微启带点无奈笑意小口。', ref: '', keyU: 0.44 },
  { id: 4, variant: 'serious', label: '抱臂·严肃', note: '头颈端正全开直视，平直轻蹙眉与水平闭唇。', ref: '', keyU: 0.44 },
  { id: 4, variant: 'dislike', label: '抱臂·嫌弃', note: '水平平压冷眼侧睨，低平眉与淡漠微撇唇。', ref: '', keyU: 0.44 },
  // 03 抵颌三变体
  { id: 2, variant: 'ponder', label: '抵颌·思索', note: '垂眸略偏一侧，眉眼放松，静滞微张小口。', ref: '', keyU: 0.44 },
  { id: 2, variant: 'skeptical', label: '抵颌·怀疑', note: '偏头定睛审视，单侧挑眉不对称与轻压眼睑。', ref: '', keyU: 0.44 },
  { id: 2, variant: 'eureka', label: '抵颌·想通', note: '先短促垂眸，再豁然舒开眼睑、目光回正浅笑。', ref: '', keyU: 0.56, altU: 0.22 },
  // 04 伸掌两变体
  { id: 3, variant: 'cheer', label: '伸掌·打气', note: '抬眼直视并明快点头，眉眼舒展开口鼓励。', ref: '', keyU: 0.44, altU: 0.54 },
  { id: 3, variant: 'comfort', label: '伸掌·安慰', note: '柔和侧首注视、闭唇浅笑，掌心多停留一拍。', ref: '', keyU: 0.48 },
] as const

const variantByGesture: Record<number, readonly ReactionVariant[]> = {
  2: ['ponder', 'skeptical', 'eureka'],
  3: ['cheer', 'comfort'],
  4: ['smug', 'pout', 'resigned', 'serious', 'dislike', 'dot_shock', 'aggrieved'],
}

export function validVariantFor(id: number, variant?: string): ReactionVariant | undefined {
  if (!variant) return undefined
  const list = variantByGesture[id]
  return list && (list as readonly string[]).includes(variant) ? (variant as ReactionVariant) : undefined
}

const unit = (v: number) => Math.max(0, Math.min(1, v))
const ease = (t: number) => {
  const v = unit(t)
  return v * v * (3 - 2 * v)
}
const arc = (u: number, a: number, b: number, c: number, d: number) =>
  ease((u - a) / (b - a)) * ease((d - u) / (d - c))

export function applyVariantPose(id: number, variant: ReactionVariant, u: number, sit: boolean, p: Pose): Pose {
  const hold = arc(u, .055, .24, .68, .94)
  const f: NonNullable<Pose['features']> = (p.features = {
    iris: 1, open: 0, slant: 0, width: 1, depth: 1, curl: 0, pout: 0, tint: 0,
  })
  p.variant = variant
  p.blink = 0
  p.drowsiness = 0
  p.gazeX = 0
  p.gazeY = 0
  p.tilt = 0
  p.nod = 0
  p.smile = 0
  p.blush = 0
  p.brow = 0
  p.mouth = 0
  p.mouthShape = 0
  p.breath = 0
  p.eyeAccent = undefined

  const k = arc(u, .03, .18, .72, .95)

  switch (variant) {
    // --- 05 抱臂五变体 ---
    case 'smug': {
      const quip = arc(u, .22, .35, .52, .66)
      p.state = '抱臂·得意'
      p.tilt = .72 * hold
      p.nod = -.68 * hold + .14 * quip
      p.gazeX = -.36 * hold
      p.gazeY = .14 * hold
      p.brow = .18 * hold
      p.drowsiness = .42 * hold
      p.smile = .92 * hold
      p.mouth = .56 * quip
      p.mouthShape = .34 * quip
      p.blush = .24 * hold
      p.breath = .55 * arc(u, .06, .24, .46, .74)
      f.slant = 6.8 * hold
      f.width += .18 * quip
      f.depth += .82 * quip
      f.curl = 1.0 * quip
      f.tint = .16 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'pout': {
      const turnAway = arc(u, .04, .16, .48, .66)
      const peekBack = arc(u, .52, .64, .76, .90)
      p.state = '抱臂·赌气'
      p.tilt = -(sit ? .82 : .92) * hold
      p.nod = .18 * hold
      p.gazeX = -.78 * turnAway + .18 * peekBack
      p.gazeY = .08 * turnAway - .04 * peekBack
      p.brow = -.76 * hold
      p.drowsiness = 0
      p.smile = -.85 * hold
      p.blush = .42 * hold
      p.breath = -.42 * arc(u, .08, .22, .45, .72)
      f.open = 3.2 * hold
      f.pout = .82 * hold
      f.width = 1 - .44 * hold
      f.tint = .34 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'resigned': {
      const sigh = arc(u, .10, .26, .64, .88)
      p.state = '抱臂·无奈'
      p.breath = -.95 * sigh
      p.nod = .48 * sigh
      p.tilt = .36 * sigh
      p.gazeX = 0
      p.gazeY = .04 * hold
      p.brow = .56 * hold
      p.blink = 0
      p.drowsiness = .42 * hold
      p.smile = .16 * sigh
      p.mouth = .24 * sigh
      p.mouthShape = -.35 * sigh
      p.blush = 0
      if (hold > 0.005) f.browStyle = 'troubled'
      if (sigh > 0.005) f.mouthStyle = 'sighSmile'
      if (k) f.accent = { id, k }
      break
    }
    case 'serious': {
      p.state = '抱臂·严肃'
      p.tilt = .12 * hold
      p.nod = .08 * hold
      p.gazeX = 0
      p.gazeY = 0
      p.brow = -.34 * hold
      p.drowsiness = .04 * hold
      p.smile = -.15 * hold
      p.breath = -.22 * arc(u, .08, .26, .56, .84)
      f.open = .8 * hold
      f.width = 1 - .50 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'dislike': {
      p.state = '抱臂·嫌弃'
      p.tilt = -.64 * hold
      p.nod = -.26 * hold
      p.gazeX = .56 * hold
      p.gazeY = .12 * hold
      p.brow = -.38 * hold
      p.drowsiness = .56 * hold
      p.smile = -.68 * hold
      p.mouth = .08 * hold
      p.mouthShape = -.25 * hold
      p.breath = -.30 * arc(u, .08, .24, .54, .82)
      f.pout = .35 * hold
      f.width = 1 - .42 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'dot_shock': {
      p.state = '抱臂·呆萌惊愕'
      p.facePatch = u > 0.02 && u < 0.98 ? 'P2-17' : undefined
      p.nod = -.16 * hold
      p.blush = .68 * hold
      p.breath = .22 * arc(u, .06, .24, .64, .92)
      f.tint = p.blush
      break
    }
    case 'aggrieved': {
      p.state = '抱臂·委屈失落'
      p.facePatch = u > 0.02 && u < 0.98 ? 'P0-06' : undefined
      p.eyeAccent = 'sad'
      p.nod = .30 * hold
      p.tilt = (sit ? .18 : .22) * hold
      p.blush = 0
      p.breath = -.58 * hold
      f.tint = 0
      break
    }

    // --- 03 抵颌三变体 ---
    case 'ponder': {
      p.state = '抵颌·思索'
      p.gazeY = .58 * hold
      p.gazeX = -.38 * hold
      p.tilt = .52 * hold
      p.nod = .42 * hold
      p.brow = .16 * hold
      p.drowsiness = .22 * hold
      p.blink = arc(u, .68, .72, .74, .80)
      p.smile = -.18 * hold
      p.mouth = .14 * hold
      p.mouthShape = -.75 * hold
      p.breath = .32 * arc(u, .10, .30, .52, .82)
      f.width = 1 - .48 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'skeptical': {
      const probe = arc(u, .24, .36, .52, .66)
      p.state = '抵颌·怀疑'
      p.tilt = (sit ? .92 : .88) * hold
      p.gazeX = -.24 * hold
      p.gazeY = .04 * hold
      p.nod = .10 * hold
      p.brow = -.08 * hold
      p.drowsiness = .36 * hold
      p.smile = -.58 * hold
      p.mouth = .12 * probe
      p.mouthShape = -.35 * probe
      p.breath = .24 * arc(u, .10, .28, .50, .80)
      f.slant = 2.2 * hold
      f.pout = .48 * hold
      f.width = 1 - .46 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'eureka': {
      const think = arc(u, .04, .16, .28, .40)
      const spark = arc(u, .32, .46, .76, .94)
      const say = arc(u, .38, .50, .66, .80)
      p.state = '抵颌·想通'
      p.gazeY = .36 * think - .06 * spark
      p.gazeX = -.20 * think
      p.tilt = .42 * think + .16 * spark
      p.nod = .28 * think - .34 * spark
      p.brow = -.10 * think + .46 * spark
      p.drowsiness = .30 * think
      p.smile = -.25 * think + .92 * spark
      p.mouth = .42 * say
      p.mouthShape = .45 * say
      p.blush = .22 * spark
      p.breath = .64 * arc(u, .30, .44, .60, .84)
      f.open = 3.8 * spark
      f.iris = 1 + .04 * spark
      f.curl = .72 * spark
      f.depth = 1 + .75 * spark
      f.tint = .18 * spark
      if (spark) f.accent = { id, k: spark }
      break
    }

    // --- 04 伸掌两变体 ---
    case 'cheer': {
      const say = arc(u, .22, .34, .52, .66)
      const nod = arc(u, .42, .54, .60, .78)
      p.state = '伸掌·打气'
      p.gazeX = 0
      p.gazeY = -.10 * hold
      p.tilt = .42 * hold
      p.nod = -.22 * hold + .58 * nod
      p.brow = .42 * hold
      p.drowsiness = .08 * hold
      p.smile = .88 * hold
      p.mouth = .36 * say
      p.mouthShape = .45 * say
      p.blush = .30 * hold
      p.breath = .62 * arc(u, .08, .24, .48, .72) - .32 * nod
      f.open = 2.4 * hold
      f.slant = 1.8 * hold
      f.curl = .65 * hold
      f.depth = 1 + .65 * say
      f.tint = .24 * hold
      if (k) f.accent = { id, k }
      break
    }
    case 'comfort': {
      const calm = arc(u, .05, .24, .76, .96)
      p.state = '伸掌·安慰'
      p.tilt = (sit ? .92 : .98) * calm
      p.nod = .42 * calm
      p.gazeX = -.10 * calm
      p.gazeY = .14 * calm
      p.brow = .34 * calm
      p.drowsiness = .18 * calm
      p.blink = arc(u, .64, .69, .71, .78)
      p.smile = .54 * calm
      p.blush = .56 * calm
      p.breath = .42 * arc(u, .08, .26, .52, .74)
      f.open = .6 * calm
      f.width = 1 - .28 * calm
      f.tint = .48 * calm
      break
    }
  }
  return p
}

// Variant-specific upper/lower lid curve refinements (never repaints iris).
export function variantLids(variant: ReactionVariant, k: number, right: boolean, blink: number, values: number[]): number[] {
  const q = k * (1 - ease(blink / .64))
  if (q <= 0.001) return values
  const s = right ? 1 : -1
  let ref: number[] | undefined
  if (variant === 'dislike') {
    // Subtly curved disdainful half-lidded upper lash (not ruler-flat)
    ref = [22.8, 17.8, 18.4, 24.2, 53.4]
  } else if (variant === 'pout') {
    // Wide round open eye, firm outer corner
    ref = [19.8, 0.2, 0.8, 23.8, 56.8]
  } else if (variant === 'resigned') {
    // Gently lowered open upper lids looking straight at user (P0-03)
    ref = [20.6, 11.6, 12.2, 24.4, 54.6]
  } else if (variant === 'serious') {
    // Balanced standard open eye
    ref = [20.4, 3.0, 3.6, 24.4, 55.6]
  } else if (variant === 'smug') {
    // Half-lidded smirk with crisp lifted outer flick
    ref = [18.4 + s * .4, 14.6, 14.4, 16.5 - s * .35, 54.0]
  } else if (variant === 'skeptical') {
    // Moderately narrowed scrutinizing lid
    ref = [19.2, 13.8, 13.5, 19.6, 53.8]
  } else if (variant === 'eureka') {
    // Bright open eyes on illumination
    ref = [19.6, -1.2, -0.8, 23.2, 56.4]
  } else if (variant === 'cheer') {
    ref = [19.4, 0.8, 1.2, 23.4, 55.8]
  }
  if (!ref) return values
  return values.map((v, i) => v + (ref![i] - v) * q)
}

export function variantLowerLine(variant: ReactionVariant, k: number, blink: number): number {
  const q = k * (1 - ease(blink / .6))
  if (variant === 'dislike') return 0.92 * q
  if (variant === 'smug') return 0.85 * q
  if (variant === 'skeptical') return 0.55 * q
  if (variant === 'resigned') return 0.26 * q
  if (variant === 'pout' || variant === 'serious') return 0.25 * q
  return 0
}

// Variant-specific mouth rendering for tiny-o, flat-dot, tight-pout, and D-smile.
export function variantMouth(c: CanvasRenderingContext2D, p: Pose): boolean {
  const variant = p.variant
  if (!variant || !p.features?.accent) return false
  const { k } = p.features.accent
  if (k < 0.04) return false

  if (variant === 'serious') {
    c.save()
    c.lineCap = 'round'
    c.strokeStyle = '#92544f'
    c.lineWidth = 1.12
    c.beginPath()
    c.moveTo(-4.8, 0.3)
    c.quadraticCurveTo(0, 0.7, 4.8, 0.2)
    c.stroke()
    c.restore()
    return true
  }

  if (variant === 'pout') {
    c.save()
    c.lineCap = 'round'
    c.strokeStyle = '#8b4e4b'
    c.lineWidth = 1.15
    c.beginPath()
    c.moveTo(-5.8, 1.6)
    c.quadraticCurveTo(0, -1.2, 5.8, 1.7)
    c.stroke()
    c.fillStyle = '#e3b5a3b0'
    c.beginPath()
    c.ellipse(0.2, 3.1, 2.3, 0.48, 0, 0, Math.PI * 2)
    c.fill()
    c.restore()
    return true
  }

  if (variant === 'ponder') {
    const open = unit(p.mouth / 0.18)
    if (open < 0.05) return false
    c.save()
    const rx = 2.6 + 1.4 * open
    const ry = 2.0 + 1.8 * open
    c.fillStyle = '#e59a8d'
    c.beginPath()
    c.ellipse(0, 0.8, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = '#95534e'
    c.lineWidth = 0.95
    c.stroke()
    c.restore()
    return true
  }

  if (variant === 'dislike') {
    c.save()
    c.lineCap = 'round'
    c.strokeStyle = '#8e514d'
    c.lineWidth = 1.1
    c.beginPath()
    c.moveTo(-6.2, 1.2)
    c.quadraticCurveTo(-1.2, -0.4, 5.6, 1.8)
    c.stroke()
    c.restore()
    return true
  }

  return false
}

export function variantAsymmetry(variant: ReactionVariant | undefined, hold: number, p: Pose) {
  if (!variant) return undefined
  const safe = (v: number) => Math.max(-1, Math.min(1, v))
  const baseDrowsy = p.drowsiness ?? 0
  switch (variant) {
    case 'skeptical':
      // Signature asymmetric single-brow raise + subtle lid difference
      return {
        browL: safe(p.brow + 0.62 * hold),
        browR: safe(p.brow - 0.36 * hold),
        drowsyL: Math.max(0, Math.min(1.3, baseDrowsy - 0.10 * hold * (1 - p.blink))),
        drowsyR: Math.max(0, Math.min(1.3, baseDrowsy + 0.14 * hold * (1 - p.blink))),
        mouthAngle: 0.036 * hold,
        mouthSqueeze: 1 - 0.03 * hold,
      }
    case 'serious':
    case 'resigned':
      // Composed symmetrical brows & lids
      return {
        browL: safe(p.brow),
        browR: safe(p.brow),
        drowsyL: baseDrowsy,
        drowsyR: baseDrowsy,
        mouthAngle: 0,
        mouthSqueeze: 1,
      }
    case 'dislike':
      return {
        browL: safe(p.brow - 0.10 * hold),
        browR: safe(p.brow + 0.08 * hold),
        drowsyL: Math.max(0, Math.min(1.3, baseDrowsy + 0.06 * hold)),
        drowsyR: Math.max(0, Math.min(1.3, baseDrowsy + 0.06 * hold)),
        mouthAngle: -0.024 * hold,
        mouthSqueeze: 1 - 0.02 * hold,
      }
    default:
      return undefined
  }
}

export function variantBodyDelta(id: number, variant: ReactionVariant | undefined, u: number) {
  if (!variant) return { shift: 0, rise: 0, roll: 0 }
  if (id === 4 && variant === 'resigned') {
    const sigh = arc(u, .10, .26, .64, .88)
    return { shift: 0, rise: 7.5 * sigh, roll: 0.008 * sigh }
  }
  if (id === 4 && variant === 'serious') {
    const hold = arc(u, .06, .22, .68, .92)
    return { shift: -4.0 * hold, rise: 1.8 * hold, roll: 0.012 * hold }
  }
  if (id === 4 && variant === 'pout') {
    const hold = arc(u, .05, .18, .66, .92)
    return { shift: -6.5 * hold, rise: -1.5 * hold, roll: 0.010 * hold }
  }
  return { shift: 0, rise: 0, roll: 0 }
}
