// SPDX-License-Identifier: MPL-2.0
import { Notebook, type BookPose, type TaskEvent } from './notebook'
import type { Attention } from './attention'
import type { PersonaTone } from '../shared/types'
import { interactionLine, lines } from './interaction-lines'
import type { ReactionVariant } from './reactions/variants'
import { ShortTermMood, type ShortTermMoodSnapshot } from './mood-state'
import {
  getFacialExpressionSpec,
  sampleFacialExpression,
  type ExpressionPatchId,
  type LidArt,
  type FacialExpressionId,
} from './expressions'

/** 膝上样机。时间只来自 step，坐标以双眼中点为原点，向右、向下为正。 */
export type Activity = 'quiet' | 'natural' | 'lively'

export interface Pose {
  blink: number
  /** 放松上眼睑时维持弧度，独立于完整的眨眼动作。 */
  drowsiness?: number
  eyeAccent?: 'laugh' | 'remind' | 'resigned' | 'surprised' | 'sad'
  facePatch?: ExpressionPatchId
  /** Dedicated lid pair, only visible at the end of an intentional closure. */
  lidArt?: LidArt
  /** 仅供摸摸朝日的这一帧使用。退出时沿用原有眼睑跟随与唇线。 */
  patSmile?: { lidWeight: number; lipSoftness: number; crescent?: number }
  variant?: ReactionVariant
  // Optional adjustments from the nine hand-drawn responses and 1B+ expressions.
  features?: {
    iris: number; open: number; slant: number; width: number
    depth: number; curl: number; pout: number; tint: number
    accent?: { id: number; k: number }
    browStyle?: 'default' | 'flat' | 'arch' | 'troubled' | 'sad'
    cheekStyle?: 'default' | 'softWash'
    mouthStyle?: 'default' | 'sighSmile' | 'laughPetite' | 'miniPout' | 'tinyO' | 'sadDot'
  }
  gazeX: number
  gazeY: number
  tilt: number
  nod: number
  smile: number
  blush: number
  brow: number
  mouth: number
  /** -1 圆唇，0 自然，+1 向两侧略展。闭口时归零。 */
  mouthShape?: number
  breath: number
  /** S01 shoulder lift, for the software renderer only. */
  stretch?: number
  /** Horizontal transfer of weight. The registered desktop plate applies it
   * above the knees only, leaving the shared standing strip untouched. */
  balance?: number
  /** Nib offset in the original Thinking 01 drawing. */
  writing?: { x: number; y: number; contact: boolean; lean: number }
  /** Radians from the painted, raised key pose about the fixed elbow. */
  raisedPen?: { kind: 'think' | 'direct'; angle: number }
  /** Radians about the supporting cuff during a book handoff only. */
  folioTilt?: number
  /** The binding stays still until the final wrist turn. */
  folioClose?: { close: number; grip: boolean; wrist: number }
  exhale?: number
  speech: string
  state: string
  book?: BookPose
  /** 当前视线落向纸面的程度，独立于空手垂眸。 */
  page?: number
  /** Only the aligned reading pose uses these. Sealed notebook studies omit them. */
  reading?: number
  holding?: boolean
}

// 反应结束后继续原来的事。揉头、拖动的持续时间由输入决定。
const reactions = {
  pat: ['轻抚发冠', 1.35], rub: ['轻揉发冠', Infinity], release: ['缓缓睁眼', 0.92],
  poke: ['看向指尖', 1.3], tap: ['应声抬眸', 1.65], greet: ['迎上目光', 2.1],
  shoulder: ['侧眸应声', 1.52], hand: ['垂眼浅笑', 1.68],
  hem: ['低眸看裙摆', 1.72], shoe: ['低头看鞋尖', 1.83],
  drag: ['随手移身', Infinity], drop: ['重新站稳', 0.98], surprise: ['轻惊', 1.55],
  smile: ['莞尔', 2.65], shy: ['微恼', 2.9], talk: ['轻声闲谈', 2.6],
} as const
type Reaction = keyof typeof reactions
type Rest = 'idle' | 'read' | 'sleepy' | 'glance'

const HZ = 120
const h = 1 / HZ
const unit = (n: number) => Math.min(1, Math.max(0, n))
const axis = (n: number) => Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0
const ease = (n: number) => { const x = unit(n); return x * x * (3 - 2 * x) }
const mix = (from: number, to: number, k: number) => from + (to - from) * k
const arc = (t: number, rise: number, fall: number, end: number) =>
  ease(t / rise) * ease((end - t) / (end - fall))

type LipKey = [time: number, opening: number, shape: number]

// 本地短句按意群连读。相邻韵母直接过渡，只有双唇音和标点需要收口。
function lipKeys(line: string): LipKey[] {
  const keys: LipKey[] = [[0, 0, 0]]
  let time = 0.09
  for (const part of line.match(/[^，。？！、…]+|[，。？！、…]+/g) ?? []) {
    if (/^[，。？！、…]/.test(part)) {
      time += part.includes('…') ? 0.39 : /[，、]/.test(part) ? 0.16 : 0.25
      continue
    }
    keys.push([time, 0, 0])
    for (let i = 0; i < part.length; i++) {
      const ch = part.charAt(i)
      const light = /[了的得着吧吗呀呢子]/.test(ch)
      const round = /[我说做多如无许出处去住手有留又过错不午服乎属回同]/.test(ch)
      const wide = /[你一也些歇意里气理起陪眼听轻必闭边心细给杯名线]/.test(ch)
      const open = /[朝道挑好茶看下那才还慢赶想样吓大胆妨来发哪]/.test(ch)
      const accent = !light && (i === 0 || i === part.length - 2 || open)
      const span = i === 0 ? 0.12 : light ? 0.115 : accent ? 0.19 : 0.15
      const strength = ch === '嗯' ? 0.04 : light ? 0.16 : open ? 0.40 : wide ? 0.21 : 0.26
      if (i && /[不必闭杯陪怕别边慢没吗吧名]/.test(ch)) keys.push([time + span * 0.39, 0, 0])
      // 有明显辅音的转折处稍稍收窄。唇齿音收得更紧，仍然保持连读。
      else if (i && /[给听道看过来住说茶挑朝发服妨放]/.test(ch)) {
        const narrow = /[发服妨放]/.test(ch)
        const previous = keys[keys.length - 1]!
        keys.push([time + span * 0.36, narrow ? 0.045 : 0.095, previous[2] * 0.48])
      }
      time += span
      keys.push([time, strength * (accent ? 1.15 : 1), round ? -0.78 : wide ? 0.65 : 0])
    }
    time += 0.115
    keys.push([time, 0, 0])
  }
  return keys
}

function initial(seed: number) {
  return {
    seed, ticks: 0, fraction: 0, breathPhase: 0.17, breathPeriod: 4.7,
    blinkAt: -1, blinkLength: 0.23, nextBlink: 0, releaseLid: 0, nextRest: 0,
    inside: false, entered: 0, moved: 0, x: 0, y: 0,
    rest: 'idle' as Rest, restTime: 0, restSide: 1, spontaneousRest: false,
    reaction: null as Reaction | null, started: 0, side: 0, guarded: false,
    expr: null as { id: FacialExpressionId; elapsed: number; duration: number; blush: number; token: number } | null,
    exprToken: 0,
    irritation: 0, lastPoke: -10, warmth: 0,
    nextLine: 0, saidAt: -10, lastLine: new Map<keyof typeof lines, number>(),
    lips: [] as LipKey[], lipIndex: 0,
    notebook: undefined as Notebook | undefined, quickAt: -1,
    active: new Set<string>(), ended: new Set<string>(),
    pose: {
      blink: 0, drowsiness: 0, gazeX: 0, gazeY: 0, tilt: 0, nod: 0, smile: 0, blush: 0,
      brow: 0, mouth: 0, mouthShape: 0, breath: 0, speech: '', state: '静静相伴',
    } as Pose,
  }
}

export class Behavior {
  activity: Activity = 'natural'
  userTitle = '朝日'
  tone: PersonaTone = 'balanced-warm'
  private quiet = false
  private readonly moodState = new ShortTermMood()
  get reacting() { return !!this.s.reaction || !!this.s.expr }
  get napping() { return this.s.rest === 'sleepy' }
  get activeExpression() {
    const e = this.s.expr
    return e ? { id: e.id, elapsed: e.elapsed, duration: e.duration, token: e.token } : undefined
  }
  get activeReaction() {
    return this.s.reaction ? { id: this.s.reaction, elapsed: this.s.ticks * h - this.s.started } : undefined
  }
  get guarded() { return this.moodState.guarded }
  get affectionate() { return this.moodState.affectionate }
  get sulking() { return this.moodState.sulking }
  get justReconciled() { return this.moodState.justReconciled }
  moodSnapshot(): ShortTermMoodSnapshot { return this.moodState.snapshot() }
  private readonly seed: number
  private s: ReturnType<typeof initial>

  constructor(seed = 20261227, private readonly attention?: Attention) {
    this.seed = seed >>> 0
    this.s = initial(this.seed)
    this.scheduleIdle()
  }

  reset(): void {
    this.attention?.reset()
    this.moodState.reset()
    this.s = initial(this.seed)
    this.scheduleIdle()
  }

  playExpression(id: FacialExpressionId, opts?: { blush?: number }): void {
    const s = this.s
    const spec = getFacialExpressionSpec(id)
    s.reaction = null
    s.rest = 'idle'
    s.expr = {
      id,
      elapsed: 0,
      duration: spec.duration,
      blush: opts?.blush ?? (id === 'dot_shock' ? 0.68 : 0),
      token: ++s.exprToken,
    }
  }

  stopExpression(): void {
    if (this.s.expr) {
      this.s.expr = null
      delete this.s.pose.facePatch
      delete this.s.pose.eyeAccent
      delete this.s.pose.features
    }
  }

  // A menu performance takes over from a touch or a spoken line.
  // Keep the gaze, blink clock and accumulated warmth/irritation intact.
  interruptInteraction(): void {
    const s = this.s
    s.reaction = null
    this.stopExpression()
    s.rest = 'idle'
    this.clearSpeech()
    s.nextRest = Math.max(s.nextRest, s.ticks * h + 5)
  }

  private clearSpeech() {
    const p = this.s.pose
    if (!p.speech) return
    p.mouth = p.mouthShape = 0
    p.speech = ''
  }

  // Keep the user's activity preference, blink clock and touch history.
  setQuiet(quiet: boolean) {
    this.quiet = quiet
    const s = this.s
    if (quiet) {
      s.rest = 'idle'
      this.clearSpeech()
    }
    s.nextRest = Math.max(s.nextRest, s.ticks * h + 5)
  }

  // Defer spontaneous glances without silencing explicit touches or changing
  // the user's activity setting. Give the end of a focus round room to land.
  deferRest(dt: number) {
    const s = this.s
    // A nod can arrive halfway through an idle glance. Don't resume the
    // old gaze after the nod, but leave a hand-picked rest pose alone.
    if (s.spontaneousRest) {
      s.rest = 'idle'
      s.spontaneousRest = false
    }
    s.nextRest = Math.max(s.nextRest, s.ticks * h + dt + 5)
  }

  private random(): number {
    this.s.seed = (Math.imul(1664525, this.s.seed) + 1013904223) >>> 0
    return this.s.seed / 4294967296
  }

  private scheduleIdle() {
    this.s.nextBlink = 2.6 + this.random() * 1.8
    this.s.nextRest = 6 + this.random() * 3
  }

  look(x: number, y: number, inside: boolean): void {
    const s = this.s
    const now = s.ticks * h
    x = axis(x)
    y = axis(y)
    if (inside && !s.inside) s.entered = now
    if (!s.inside || Math.abs(x - s.x) + Math.abs(y - s.y) > 0.01) {
      s.moved = now
      s.x = x
      s.y = y
    }
    s.inside = inside
  }

  private blink(length: number) {
    const s = this.s
    const now = s.ticks * h
    if (now - s.blinkAt < s.blinkLength) return
    s.blinkAt = now
    s.blinkLength = length
    s.nextBlink = now + 3.1 + this.random() * 3.3
  }

  private say(kind: keyof typeof lines, chance: number, menuLine?: () => boolean) {
    if (this.quiet) return
    const s = this.s
    const now = s.ticks * h
    if (menuLine ? !menuLine() : kind !== 'talk' && (now < s.nextLine || this.random() >= chance)) return
    const choices = lines[kind]
    const last = s.lastLine.get(kind)
    let i = Math.floor(this.random() * (choices.length - (last === undefined ? 0 : 1)))
    if (last !== undefined && i >= last) i++
    s.lastLine.set(kind, i)
    s.pose.speech = interactionLine(choices[i]!, this)
    s.lips = lipKeys(s.pose.speech)
    s.lipIndex = 0
    s.saidAt = now
    s.nextLine = now + 6 + this.random() * 2
  }

  /** 本地模拟事件。空串留给演示按钮，具名任务在本次重放中使用唯一编号。 */
  task(id: string, event: TaskEvent): void {
    const s = this.s
    if (event === 'work') {
      if (s.ended.has(id) || s.active.has(id)) return
      if (!s.notebook) {
        s.notebook = new Notebook()
        s.pose.book = s.notebook.book
        s.pose.page = 0
        s.rest = 'idle'
        if (s.reaction !== 'rub' && s.reaction !== 'drag') {
          s.reaction = null
          // 在翻开手账时眨眼，让第一次落笔的视线保持清楚。
          s.nextBlink = Math.min(s.nextBlink, s.ticks * h + Notebook.openingBlink)
        }
      } else if (s.notebook.book.result !== 'working') return
      s.active.add(id)
      return
    }
    if (event !== 'done' && event !== 'cancel' && event !== 'error') return
    if (!s.notebook || !s.active.delete(id)) return
    if (id) s.ended.add(id)
    else s.quickAt = -1
    if (!s.active.size) s.notebook.finish(event, !!s.reaction)
  }

  act(id: string, side = 0, menuLine?: () => boolean): void {
    const s = this.s
    const now = s.ticks * h
    if (id === 'work' || id === 'done' || id === 'cancel' || id === 'error') {
      this.task('', id)
      return
    }
    if (id === 'quick') {
      if (!s.notebook) {
        this.task('', 'work')
        // 仅此演示主动安排一条模拟完成事件。真实的静默从不代表成功。
        s.quickAt = s.ticks + Math.round(0.23 * HZ)
      }
      return
    }
    if (id === 'blink') {
      this.blink(0.25)
      if (menuLine) this.say('blink', 0, menuLine)
      return
    }
    if (id === 'read' || id === 'sleepy') {
      if (s.notebook) return
      s.rest = id
      s.spontaneousRest = false
      s.restTime = 0
      if (s.reaction !== 'rub' && s.reaction !== 'drag') s.reaction = null
      this.say(id, 0.28, menuLine)
      return
    }
    if (!Object.prototype.hasOwnProperty.call(reactions, id)) return
    if (id === 'release') {
      if (s.reaction === 'drag') id = 'drop'
      else if (s.reaction !== 'rub') return
    }
    if ((id === 'rub' || id === 'drag') && id === s.reaction) {
      if (side) s.side = axis(side)
      return
    }
    const action = id as Reaction
    this.stopExpression()
    if (s.rest === 'glance' || s.rest === 'sleepy') s.rest = 'idle'
    s.reaction = action
    s.started = now
    s.guarded = this.moodState.level > 0.54
    if (action !== 'release') s.side = axis(side)
    s.nextRest = now + 5 + this.random() * 4
    switch (action) {
      case 'poke':
        s.side ||= s.x || 1
        this.moodState.onPoke(s.side)
        s.irritation = this.moodState.level
        s.lastPoke = now
        s.warmth = this.moodState.affection
        this.blink(0.22)
        this.say(s.irritation > 0.75 ? 'annoyed' : 'poke', 0.32, menuLine)
        break
      case 'pat':
      case 'rub':
        this.moodState.onPat(action === 'rub')
        s.irritation = this.moodState.level
        s.warmth = this.moodState.affection
        s.nextBlink = Math.max(s.nextBlink, now + 2.4)
        this.say(s.guarded ? 'soothe' : action, 0.36, menuLine)
        break
      case 'release':
        s.releaseLid = s.pose.blink
        s.nextBlink = Math.max(s.nextBlink, now + 2.2)
        break
      case 'shy':
        s.side ||= this.random() < 0.5 ? 1 : -1
        this.blink(0.31)
        this.say(action, 0.4, menuLine)
        break
      case 'shoulder':
      case 'hand':
      case 'hem':
      case 'shoe':
        this.say(action, 1)
        break
      case 'tap':
      case 'greet':
      case 'talk':
        this.say(action, 0.68)
        break
      case 'smile':
      case 'surprise':
      case 'drop':
        this.say(action, 0.26, menuLine)
        break
    }
  }

  /** 整数时步便于暂停后重放。返回独立快照，便于调用方留存对比帧。 */
  step(dt: number, allowAttention = true, allowSpeech = true): Pose {
    if (Number.isFinite(dt) && dt > 0) {
      const s = this.s
      const ticks = s.fraction + Math.min(dt, 3600) * HZ
      const count = Math.floor(ticks + 1e-9)
      s.fraction = ticks - count
      for (let i = 0; i < count; i++) this.advance(allowAttention)
    }
    // A suppressed line must not interrupt the book or reappear on unmute.
    if (!allowSpeech) this.clearSpeech()
    const copy = { ...this.s.pose }
    if (copy.book) copy.book = { ...copy.book }
    return copy
  }

  private advance(allowAttention: boolean) {
    const s = this.s
    const p = s.pose
    const now = ++s.ticks * h
    const t = now - s.started
    if (s.reaction && t >= reactions[s.reaction][1]) s.reaction = null
    const action = s.reaction
    if (s.ticks === s.quickAt) this.task('', 'done')
    const work = s.notebook?.advance(h, !!action)
    if (s.notebook && !work) {
      s.notebook = undefined
      delete p.book
      delete p.page
      s.nextRest = now + 6 + this.random() * 3
    }
    const soothing = action === 'pat' || action === 'rub'
    const mood = this.moodState.step(h, action, !!work)
    s.irritation = mood.irritation
    s.warmth = mood.warmth
    const cross = ease((s.irritation - 0.54) / 0.44)
    const warm = s.warmth * (1 - cross)

    // Keep the original simple follow in standalone art studies. In the
    // player, never accumulate a greeting behind a task or another gesture.
    const free = allowAttention && !work && !action && !cross &&
      (s.rest === 'idle' || s.rest === 'glance')
    if (!free) this.attention?.reset()
    const target = free ? this.attention?.step(now, s.inside, s.x, s.y) : undefined
    const age = now - s.entered
    const focus = this.attention ? Number(!!target) :
      s.inside ? ease((age - 0.14) / 0.11) * ease((4.6 - (now - s.moved)) / 1.6) : 0
    if (!action && s.rest !== 'idle') {
      s.restTime += h
      const duration = s.rest === 'read' ? 6.2 : s.rest === 'sleepy' ? 4.3 : 2.3
      if (s.restTime >= duration || (s.rest === 'glance' && focus)) {
        s.rest = 'idle'
        s.nextRest = now + (this.activity === 'lively' ? 4 : 11) + this.random() * 5
      }
    }
    if (!this.quiet && !work && !action && !focus && !cross && s.rest === 'idle' && now >= s.nextRest && this.activity !== 'quiet') {
      s.rest = this.activity === 'lively' && this.random() < 0.28 ? 'read' : 'glance'
      s.spontaneousRest = true
      s.restSide = this.random() < 0.5 ? -1 : 1
      s.restTime = 0
    }

    if (target?.blink && now - s.blinkAt > 1.2) this.blink(.25)
    let gazeX = target?.gazeX ?? 0.85 * s.x * focus
    let gazeY = target?.gazeY ?? 0.78 * s.y * focus
    let tilt = target?.tilt ?? gazeX * ease((age - 0.26) / 0.18) * 0.4
    let nod = target?.nod ?? gazeY * ease((age - 0.26) / 0.18) * 0.4
    let smile = target?.smile ?? 0, blush = 0, brow = target?.brow ?? 0
    let lid = 0, relaxed = target?.relaxed ?? 0
    let state = focus ? '迎上目光' : '静静相伴'
    const u = s.restTime
    let page = work?.page ?? 0
    if (work) {
      state = work.state
      gazeX = work.gazeX
      gazeY = page
      nod = 0.9 * page
      tilt = -0.11 * page
      smile = work.smile
      brow = work.brow
    } else if (s.rest === 'read') {
      const reading = ease((6.2 - u) / 0.85)
      gazeX = mix(gazeX, -0.16 + 0.27 * ease((u - 1.1) / 1.8), reading)
      gazeY = mix(gazeY, 0.91, reading)
      nod = 0.66 * arc(u, 0.72, 5.56, 6.2)
      tilt = -0.12 * reading
      smile = (-0.31 + 0.95 * ease((u - 3.55) / 0.85)) * reading
      state = u < 4 ? '垂眸思索' : '若有所悟'
    } else if (s.rest === 'sleepy') {
      // 目光先落下，颈肩稍后放松。中途只闭眼一次，半闭只作过渡。
      const drowsy = arc(u - 0.18, 0.88, 3.06, 4.12)
      gazeY = mix(gazeY, 0.55, arc(u, 0.54, 2.94, 3.94))
      nod = 0.45 * drowsy
      tilt = 0.39 * drowsy
      relaxed = arc(u - 0.12, 0.76, 2.44, 3.47)
      lid = arc(u - 0.98, 0.20, 1.53, 1.79)
      s.nextBlink = Math.max(s.nextBlink, now + 1.4)
      state = '微困'
    } else if (s.rest === 'glance') {
      const glance = arc(u, 0.28, 1.48, 1.9)
      gazeX = s.restSide * 0.45 * glance
      gazeY = 0.18 * glance
      tilt = s.restSide * 0.21 * arc(u - 0.2, 0.42, 1.54, 2.07)
      state = '侧眸'
    }

    if (action) {
      const side = s.side
      const k = ease((reactions[action][1] - t) / 0.4) * (work?.answer ?? 1)
      let x = 0, y = 0, lean = 0, dip = 0, lip = 0
      lid *= 1 - k
      state = reactions[action][0]
      if (work) {
        page *= 1 - k
        if (work.pause < 0.24) state = '停笔'
        else if (action === 'release' && t > 0.56) {
          state = p.book?.result === 'working' ? '找回原行' : work.state
        } else if (soothing || action === 'release') state = '抬眸回应'
      }
      switch (action) {
        case 'pat':
        case 'rub': {
          const relax = s.guarded ? ease((t - 0.24) / 0.56) : 1
          const held = action === 'rub'
          lid = relax * (held ? ease(t / 0.23) : arc(t, 0.15, 0.34, 0.59))
          x = -side * 0.52 * (1 - relax)
          lean = side * (0.55 * relax - 0.29)
          dip = (held ? 0.51 : 0.36 * arc(t, 0.21, 0.4, 0.91)) * relax
          lip = (held ? 0.59 : 0.44) * relax
          if (work) {
            // 持本时停笔、合眼、抬眸依次发生，长按也能看到她正面回应。
            lid = relax * arc(work.pause - 0.26, 0.105, 0.19, 0.405)
            dip = 0.35 * lid
            lean *= 0.54
            lip = 0.32 * relax
          } else if (s.guarded && relax < 0.4) {
            state = '略显别扭'
          } else if (s.guarded && relax < 0.85) {
            state = '缓缓松动'
          }
          blush = 0.36 * relax * k
          break
        }
        case 'release':
          lid = s.releaseLid * ease((0.32 - t) / 0.27)
          lean = side * 0.19 * ease((0.54 - t) / 0.54)
          dip = (work ? s.releaseLid : 1) * 0.43 * ease((0.43 - t) / 0.43)
          lip = 0.42
          break
        case 'poke':
          x = side * 0.91 * ease((t - 0.055) / 0.1)
          y = 0.13
          lean = -side * 0.57
          dip = -0.33 * arc(t, 0.09, 0.21, 0.65)
          brow = 0.73 * (1 - cross) * k
          lip = -0.42
          break
        case 'drag':
          x = side * 0.42
          y = -0.33
          lean = -side * 0.66
          dip = -0.42
          brow = 0.56
          lip = -0.28
          break
        case 'drop':
          dip = 0.57 * arc(t, 0.12, 0.15, 0.57)
          break
        case 'surprise':
          x = side * 0.72
          dip = -0.57 * ease((1.15 - t) / 0.77)
          brow = 0.94 * k
          lip = -0.44
          break
        case 'shy':
          x = -side * 0.67
          y = 0.42
          lean = -side * 0.23
          dip = 0.37
          blush = 0.81 * k
          lip = 0.47
          break
        case 'smile':
          lip = 0.83
          dip = -0.28
          break
        case 'shoulder':
          x = side * .70 * arc(t, .13, .58, 1.05)
          lean = side * .32 * arc(t - .07, .22, .72, 1.19)
          dip = -.20
          lip = .24
          break
        case 'hand':
          x = side * .41 * arc(t, .14, .57, .97)
          y = .48 * arc(t, .14, .57, .97)
          dip = .23 * arc(t - .05, .17, .6, 1.03)
          lip = .46 * ease((t - .3) / .36)
          break
        case 'hem':
          x = side * .32 * arc(t, .18, .7, 1.18)
          y = .68 * arc(t, .19, .77, 1.22)
          dip = .38 * arc(t - .08, .26, .82, 1.29)
          lean = side * .19
          lip = .2
          break
        case 'shoe':
          x = side * .18
          y = .87 * arc(t, .19, .84, 1.29)
          dip = .53 * arc(t - .07, .32, .88, 1.36)
          brow = .26 * k
          lip = .17 * ease((t - .75) / .34)
          break
        case 'greet':
        case 'tap':
        case 'talk':
          x = side * 0.51
          lean = side * 0.21
          dip = -0.28 + 0.54 * arc(t - 0.34, 0.27, 0.33, 0.89)
          lip = action === 'greet' ? 0.45 : 0.18
          break
      }
      gazeX = mix(gazeX, x, k)
      gazeY = mix(gazeY, y, k)
      tilt = mix(tilt, lean, k)
      nod = mix(nod, dip, k)
      smile = mix(smile, lip, k)
    }

    if (!work && !action && mood.phase === 'sulking') {
      tilt = axis(mood.sulkSide * 0.46 * cross)
      gazeX = axis(mix(mood.sulkSide * 0.62 * cross, -mood.sulkSide * 0.10, mood.peek))
      gazeY = axis(0.08 * cross)
      blush = Math.max(blush, 0.24 * mood.peek)
      state = mood.peek > 0.25 ? '偷偷看你' : '微恼'
    } else if (!work && !action && mood.phase === 'reconciled') {
      smile = axis(smile + 0.22 * mood.reconcile)
      blush = Math.max(blush, 0.18 * mood.reconcile)
    } else if (cross > 0.45 && (!action || action === 'poke') && !work) {
      state = '微恼'
    }
    if (now >= s.nextBlink && lid < 0.08 && !soothing && !work?.guardBlink) this.blink(0.21 + 0.07 * this.random())
    const blink = arc((now - s.blinkAt) / s.blinkLength, 0.29, 0.49, 1)
    p.drowsiness = mix(p.drowsiness ?? 0, relaxed, 0.13)
    if (p.drowsiness < 0.0005) p.drowsiness = 0
    p.blink = Math.max(p.blink - 10 * h, mix(p.blink, Math.max(lid, blink), 0.63))
    if (p.blink < 0.001) p.blink = 0
    else if (p.blink > 0.999) p.blink = 1
    p.state = state
    if (work) p.page = mix(p.page ?? 0, page, 0.145)
    p.gazeX = mix(p.gazeX, gazeX, 0.145)
    p.gazeY = mix(p.gazeY, gazeY, 0.145)
    p.tilt = mix(p.tilt, tilt, 0.048)
    p.nod = mix(p.nod, nod, 0.056)
    p.smile = mix(p.smile, axis(smile + warm * (work ? 0.1 : 0.31) - cross * 0.78), 0.062)
    p.blush = mix(p.blush, unit(blush + warm * 0.39), 0.033)
    p.brow = mix(p.brow, axis(brow - cross * 0.84), 0.092)

    // 吸气、呼气间留白。周期轻微变化，频率不随活跃度加快。
    s.breathPhase += h / s.breathPeriod
    if (s.breathPhase >= 1) {
      s.breathPhase--
      s.breathPeriod = 4.2 + 1.2 * this.random()
    }
    p.breath = 2 * arc(s.breathPhase, 0.34, 0.4, 0.9) - 1

    // A slow change of supporting leg is independent of the breathing cycle.
    // Do not use the blink / dialogue random sequence for this motion.
    const amplitude = this.activity === 'quiet' ? .45 : this.activity === 'lively' ? 1.15 : 1
    const shift = .72 * Math.sin(.726 * now) + .28 * Math.sin(1.057 * now)
    p.balance = mix(p.balance ?? 0, amplitude * shift * (action === 'drag' ? .18 : 1), .024)

    // 气泡比吐字多停留片刻。停顿和收口不改变已进行的动作。
    const elapsed = now - s.saidAt
    let voice = 0, shape = 0
    if (p.speech) {
      while (s.lipIndex + 1 < s.lips.length && elapsed >= s.lips[s.lipIndex + 1]![0]) s.lipIndex++
      const a = s.lips[s.lipIndex]!
      const b = s.lips[s.lipIndex + 1]
      if (b) {
        const k = ease((elapsed - a[0]) / (b[0] - a[0]))
        voice = mix(a[1], b[1], k)
        shape = mix(a[2], b[2], k)
      }
    }
    const gasp = action === 'surprise' ? 0.33 * arc(t, 0.14, 0.42, 0.76) : 0
    p.mouth = mix(p.mouth, Math.max(gasp, voice), 0.27)
    if (p.mouth < 0.001 || (!voice && !gasp && p.mouth < 0.01)) p.mouth = 0
    p.mouthShape = p.mouth ? mix(p.mouthShape ?? 0, gasp > voice ? -0.32 : shape, 0.27) : 0
    if (p.speech && elapsed > 1.65 + p.speech.length / 6.4) p.speech = ''

    // Standalone 1B+ facial expression channel (P0-12 / P0-07 / P2-17 / P0-06).
    // Preserves natural body breathing & balance while cleanly driving the face.
    if (s.expr) {
      s.expr.elapsed += h
      if (s.expr.elapsed >= s.expr.duration) {
        this.stopExpression()
      } else {
        const ep = sampleFacialExpression(s.expr.id, s.expr.elapsed, false, s.expr.blush)
        p.facePatch = ep.facePatch
        p.eyeAccent = ep.eyeAccent
        p.features = ep.features ? { ...ep.features } : undefined
        p.gazeX = ep.gazeX
        p.gazeY = ep.gazeY
        p.blink = ep.blink
        p.drowsiness = ep.drowsiness ?? 0
        p.brow = ep.brow
        p.smile = ep.smile
        p.blush = ep.blush
        p.mouth = ep.mouth
        p.mouthShape = ep.mouthShape ?? 0
        p.tilt = ep.tilt
        p.nod = ep.nod
        p.state = ep.state
        if (ep.facePatch) s.nextBlink = Math.max(s.nextBlink, now + 0.8)
      }
    } else if (p.facePatch || p.eyeAccent || p.features) {
      delete p.facePatch
      delete p.eyeAccent
      delete p.features
    }
  }
}
