// SPDX-License-Identifier: MPL-2.0
// Standalone 1B+ parametric facial expressions (zero DOM, zero LLM).
// Reusable by Portrait (close-up, stand 810, sit 810), Reading (holding book),
// offline review pages, and Phase 4 triggers without adding a 10th arm gesture.
import type { Pose } from './behavior'

export type ExpressionPatchId = 'P2-17' | 'P0-06'
export type LidArt = 'gentle' | 'still'
type LidLayer = LidArt | 'clean'
export type ExpressionsManifest = Record<ExpressionPatchId, string> & Partial<Record<LidLayer, string>>
export type ExpressionPatches = Partial<Record<ExpressionPatchId | LidLayer, HTMLImageElement>>

export const EXPRESSION_PATCH_IDS: readonly ExpressionPatchId[] = ['P2-17', 'P0-06'] as const

export async function loadExpressionPatches(manifest: ExpressionsManifest): Promise<ExpressionPatches> {
  const patches: ExpressionPatches = {}
  async function load(id: ExpressionPatchId | LidLayer, scale: number) {
    const src = manifest[id]
    if (!src) return
    const img = new Image()
    img.src = src
    await img.decode()
    if (img.naturalWidth !== 298 * scale || img.naturalHeight !== 177 * scale)
      throw Error('高清表情差分尺寸不符 ' + id)
    patches[id] = img
  }
  // Historical pages have only the two full expressions. An unavailable
  // optional lid layer must not disable either of those or ordinary blinks.
  const lids = ['gentle', 'still', 'clean'] as const
  await Promise.all([
    ...EXPRESSION_PATCH_IDS.map(id => load(id, 1)),
    ...lids.map(id => load(id, 4).catch(() => undefined)),
  ])
  return patches
}

export type FacialExpressionId = 'tsundere_avert' | 'mild_surprise' | 'dot_shock' | 'aggrieved'

export interface FacialExpressionSpec {
  id: FacialExpressionId
  code: 'P0-12' | 'P0-07' | 'P2-17' | 'P0-06'
  label: string
  ref: string
  duration: number
  keyTime: number
  altTime?: number
  note: string
}

export const FACIAL_EXPRESSIONS: readonly FacialExpressionSpec[] = [
  {
    id: 'tsundere_avert',
    code: 'P0-12',
    label: '傲娇飘眼／装没听见',
    ref: '',
    duration: 3.1,
    keyTime: 0.78,
    altTime: 1.22,
    note: '双瞳同向心虚飘移→停顿→偷看一眼→再次同向移开→自然恢复，柔和纯渐变脸红多留约 1 秒。',
  },
  {
    id: 'mild_surprise',
    code: 'P0-07',
    label: '正常写实轻惊',
    ref: '',
    duration: 1.1,
    keyTime: 0.44,
    note: '高拱轻惊眉、满尺寸原画红眸上缘克制露白、小圆 o 口，保留 1A C 版清透原画红眸。',
  },
  {
    id: 'dot_shock',
    code: 'P2-17',
    label: '呆萌豆豆眼惊愕',
    ref: '',
    duration: 1.0,
    keyTime: 0.45,
    note: 'Codex 高清正面豆豆眼局部差分，突然呆住 0.8～1.2 秒，期间停普通眨眼与虹膜移动、保留呼吸并叠淡淡渐变脸红。',
  },
  {
    id: 'aggrieved',
    code: 'P0-06',
    label: '委屈／小失落',
    ref: '',
    duration: 2.1,
    keyTime: 0.96,
    note: 'Codex 高清委屈闭眼局部差分，内高外垂闭眼、下垂眼褶、八字眉与极短微抿小口，全程零腮红。',
  },
] as const

const unit = (v: number) => Math.max(0, Math.min(1, v))
const ease = (t: number) => {
  const v = unit(t)
  return v * v * (3 - 2 * v)
}
const arc = (t: number, a: number, b: number, c: number, d: number) =>
  ease((t - a) / (b - a)) * ease((d - t) / (d - c))

export function getFacialExpressionSpec(id: FacialExpressionId): FacialExpressionSpec {
  return FACIAL_EXPRESSIONS.find((item) => item.id === id) ?? FACIAL_EXPRESSIONS[0]
}

export function sampleFacialExpression(
  id: FacialExpressionId,
  elapsed: number,
  sit = false,
  blushLevel = 0.68,
): Pose {
  const spec = getFacialExpressionSpec(id)
  const p: Pose = {
    blink: 0,
    drowsiness: 0,
    gazeX: 0,
    gazeY: 0,
    tilt: 0,
    nod: 0,
    smile: 0,
    blush: 0,
    brow: 0,
    mouth: 0,
    mouthShape: 0,
    breath: 0,
    state: '静静相伴',
    speech: '',
  }
  if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed >= spec.duration) return p

  const f: NonNullable<Pose['features']> = (p.features = {
    iris: 1,
    open: 0,
    slant: 0,
    width: 1,
    depth: 1,
    curl: 0,
    pout: 0,
    tint: 0,
  })

  switch (id) {
    case 'tsundere_avert': {
      // 0.00..2.18s: 察觉 -> 迅速同向移开 -> 停顿 -> 偷看一眼 -> 再次同向移开 -> 眼神恢复
      // 2.18..3.10s: 柔和纯渐变脸红多留约 0.95s 余韵
      const actEnv = arc(elapsed, 0.04, 0.24, 1.84, 2.18)
      const firstAway = arc(elapsed, 0.16, 0.36, 0.98, 1.14)
      const peekBack = arc(elapsed, 1.04, 1.18, 1.26, 1.40)
      const secondAway = arc(elapsed, 1.32, 1.50, 1.82, 2.14)
      const blushTail = arc(elapsed, 0.06, 0.32, 2.15, 3.10)

      p.state = peekBack > 0.35 ? '傲娇偷看' : actEnv > 0.05 ? '傲娇飘眼' : '微恼余韵'
      // Both pupils always dart to the same side (viewer-left, negative gazeX); never oscillate left-right.
      const awayMag = Math.max(firstAway * 0.82, secondAway * 0.78)
      p.gazeX = -(awayMag * (1 - 0.88 * peekBack) + 0.10 * peekBack)
      p.gazeY = 0.16 * awayMag + 0.02 * peekBack
      p.blink = arc(elapsed, 0.03, 0.09, 0.11, 0.18) * 0.65
      p.drowsiness = 0.10 * actEnv
      p.brow = -0.42 * actEnv
      p.tilt = -(sit ? 0.28 : 0.34) * actEnv
      p.nod = 0.10 * actEnv
      p.smile = -0.22 * actEnv
      p.blush = 0.88 * blushTail
      p.breath = -0.35 * arc(elapsed, 0.12, 0.42, 1.45, 2.05)

      f.pout = 0.90 * actEnv
      f.tint = p.blush
      if (blushTail > 0.005) f.cheekStyle = 'softWash'
      if (actEnv > 0.005) f.mouthStyle = 'miniPout'
      break
    }
    case 'mild_surprise': {
      // 0.00..1.10s: snappy intake -> brief clear hold -> calm settle
      const hold = arc(elapsed, 0.02, 0.16, 0.70, 1.08)
      p.state = '轻惊'
      p.eyeAccent = 'surprised'
      p.blink = 0
      p.drowsiness = 0
      p.gazeX = 0
      p.gazeY = 0.03 * hold
      p.brow = 0.68 * hold
      p.nod = -0.26 * hold
      p.tilt = 0
      p.smile = 0
      p.mouth = 0.17 * hold
      p.mouthShape = -0.85 * hold
      p.blush = 0
      p.breath = 0.68 * arc(elapsed, 0.02, 0.18, 0.48, 0.92)

      f.open = 3.2 * hold
      f.iris = 1
      f.tint = 0
      if (hold > 0.005) {
        f.browStyle = 'arch'
        f.mouthStyle = 'tinyO'
      }
      break
    }
    case 'dot_shock': {
      // 0.00..1.00s: sudden comic freeze with Codex HD P2-17 patch, pause normal
      // blink & iris movement, keep gentle body breath, optional soft gradient blush.
      const hold = arc(elapsed, 0.02, 0.10, 0.84, 0.98)
      const blushAmt = Math.max(0, Math.min(1, blushLevel))
      p.state = '呆萌惊愕'
      p.facePatch = 'P2-17'
      p.blink = 0
      p.drowsiness = 0
      p.gazeX = 0
      p.gazeY = 0
      p.brow = 0
      p.nod = -0.14 * hold
      p.tilt = 0
      p.smile = 0
      p.mouth = 0
      p.blush = blushAmt * arc(elapsed, 0.04, 0.18, 0.78, 0.98)
      p.breath = 0.25 * Math.sin(elapsed * Math.PI * 1.4)
      f.tint = p.blush
      break
    }
    case 'aggrieved': {
      // 0.00..2.10s: Codex HD P0-06 patch (zero blush, clean drooping closed eyes & brows).
      const hold = arc(elapsed, 0.06, 0.30, 1.62, 2.08)
      p.state = '委屈失落'
      p.facePatch = 'P0-06'
      p.eyeAccent = 'sad'
      p.blink = 0
      p.drowsiness = 0
      p.gazeX = 0
      p.gazeY = 0
      p.brow = 0
      p.nod = 0.30 * hold
      p.tilt = (sit ? 0.18 : 0.22) * hold
      p.smile = 0
      p.mouth = 0
      p.blush = 0
      p.breath = -0.60 * hold
      f.tint = 0
      break
    }
  }
  return p
}
