// SPDX-License-Identifier: MPL-2.0
import type { Activity, Pose } from './behavior'
import type { BehaviorCooldowns } from './behavior-scheduler'
import type { QuotaBand, WorkCue } from '../shared/types'
import { inTimeWindow } from '../shared/time-window'
import { poseForRaise, raiseSpan, type RaiseKind } from './raise-pen'

const spans = {
  compact: 1.48, phase: 1.48, tool_errors: 2.16, recovered: 1.34,
  think: 1.78, check: 1.32, notes: 1.72, quota: 1.68, direct: raiseSpan.direct,
}
type Small = RaiseKind | 'check' | 'notes'
type Kind = keyof typeof spans
type Moment = { kind: Kind; elapsed: number; parentId?: string; band?: QuotaBand; strong?: boolean; raised?: boolean }
type Conditions = {
  now: number; since?: number; activity: Activity; hour: number
  reading: boolean; idle: boolean; blocked: boolean
  raiseReady?: boolean; helpers?: number
  nightWindow?: { startMin: number; endMin: number }
  /** Only supplied by the isolated self-test player. Still obeys all gates. */
  previewRaise?: RaiseKind
}
function ease(t: number, a: number, b: number) {
  const v = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return v * v * (3 - 2 * v)
}
function beat(t: number, a: number, b: number, c: number, d: number) {
  return ease(t, a, b) * (1 - ease(t, c, d))
}

// No queue. Only a continuing parent owns a cue. Waiting and user input
// return the pen to Reading, which keeps the original word under the tip.
export class WorkMoments {
  private current?: Moment
  private session?: number
  private last?: Small
  private next?: number
  private helpers = 0
  private steadyAt = Infinity
  private previewed = false
  constructor(private cooldowns: BehaviorCooldowns, private random = Math.random) {}
  get active() { return !!this.current }
  get quota() { return this.current?.kind === 'quota' }
  get raising() { return !!this.current?.raised }
  get optional() { return !!this.current && !this.current.parentId && !this.quota }
  interrupt() { this.current = undefined }
  end(id: string) { if (this.raising || this.current?.parentId === id) this.interrupt() }
  private startSmall(kind: Small, now: number, canRaise: boolean, elapsed = 0) {
    this.last = kind
    this.cooldowns.start('work-small', now, 18)
    if (canRaise && (kind === 'think' || kind === 'direct')) {
      this.cooldowns.start('work-raise', now, 40)
      return this.current = { kind, elapsed, raised: true }
    }
    return this.current = { kind, elapsed }
  }
  receive(cue: WorkCue, c: Conditions) {
    if (c.blocked) return
    if (cue.kind === 'quota') {
      if (c.idle) this.current = { ...cue, elapsed: 0 }
      return
    }
    if (!c.reading || (cue.kind === 'phase' && this.random() >= .40)) return
    if (cue.kind === 'recovered' && this.current?.kind === 'tool_errors') {
      if (this.current.parentId === cue.parentId) this.current.elapsed = Math.max(1.27, this.current.elapsed)
      return
    }
    this.current = { ...cue, elapsed: 0 }
    this.cooldowns.start('work-small', c.now, 14)
  }
  step(dt: number, c: Conditions) {
    const { now, since, activity, hour } = c
    // Idle frames can skip step() entirely. Never borrow the old round's
    // deadline when the next task begins after a long break.
    if (since !== this.session) {
      if (this.raising) this.interrupt()
      this.session = since
      this.next = this.last = undefined
      this.helpers = 0
      this.previewed = false
    }
    // Count only the enabled, decoded assistant formation. Parallel main
    // jobs, disappearing visitors and waiting tasks cannot supply a target.
    const n = c.helpers ?? 0
    const count = !c.blocked && since !== undefined && Number.isSafeInteger(n) && n > 0 ? n : 0
    if (count !== this.helpers) {
      this.helpers = count
      this.steadyAt = now + 1.2
    }
    const team = count > 0 && now >= this.steadyAt
    const m = this.current
    if (c.blocked || (this.quota ? !c.idle : !c.reading) ||
        m?.raised && (!c.raiseReady || m.kind === 'direct' && !team)) this.interrupt()
    if (this.current) {
      const duration = this.current.raised && this.current.kind === 'think' ? raiseSpan.think : spans[this.current.kind]
      if ((this.current.elapsed += dt) >= duration - 1e-7) this.interrupt()
    }
    if (since === undefined) return this.current
    const canRaise = !!c.raiseReady && this.cooldowns.ready('work-raise', now)
    if (c.previewRaise) {
      const elapsed = now - since - 1.8
      if (!this.previewed && elapsed >= -1e-7) {
        this.previewed = true
        if (!m && !c.blocked && c.reading && canRaise && this.cooldowns.ready('work-small', now) &&
            elapsed <= dt + 1e-7 && elapsed < raiseSpan[c.previewRaise] && (c.previewRaise === 'think' || team))
          return this.startSmall(c.previewRaise, now, true, Math.max(0, elapsed))
      }
      return this.current
    }
    const night = c.nightWindow
      ? inTimeWindow(hour * 60, c.nightWindow.startMin, c.nightWindow.endMin)
      : (hour >= 23 || hour < 6)
    const gap = activity === 'quiet' ? 110 : activity === 'lively' ? 27 : 50
    const interval = () => gap * (.80 + .6 * this.random()) * (night ? 1.35 : 1)
    this.next ??= since + interval()
    if (now < this.next) return this.current
    this.next = now + interval()
    if (m || c.blocked || !c.reading || !this.cooldowns.ready('work-small', now) || this.random() < .2)
      return this.current
    const choices: Small[] = ['think', 'check', 'notes']
    if (canRaise && team) choices.push('direct')
    if (night) choices.push('think')
    else if (now - since > 120) choices.push('notes')
    const fresh = choices.filter(k => k !== this.last)
    return this.startSmall(fresh[Math.floor(this.random() * fresh.length)], now, canRaise)
  }
}

export function poseForWork(p: Pose, m: Moment) {
  if (m.raised && (m.kind === 'think' || m.kind === 'direct')) {
    poseForRaise(p, m.kind, m.elapsed)
    return
  }
  const t = m.elapsed
  const end = spans[m.kind]
  const k = beat(t, 0, .29, end - .38, end)
  const look = (amount: number) => {
    p.gazeX *= 1 - amount
    p.gazeY *= 1 - amount
    p.reading = p.page = (p.page ?? 0) * (1 - amount)
    p.nod -= .81 * amount
  }
  switch (m.kind) {
    case 'compact': case 'phase':
      p.state = '归拢散页'
      p.gazeX += k * (.52 - .63 * ease(t, .41, 1.06))
      p.nod += .22 * beat(t, .66, .95, 1.03, 1.36)
      p.smile += .35 * beat(t, .73, 1, 1.12, 1.48)
      break
    case 'tool_errors': {
      p.state = '停笔复核'
      p.brow -= .47 * k
      p.gazeX += .28 * k
      if (t >= .4 && t < 1.25) {
        p.state = '短暂愣住'
        p.facePatch = 'P2-17'
        p.blink = 0
        p.blush = .39 * beat(t, .4, .63, 1, 1.25)
      }
      look(beat(t, .22, .52, 1.73, end))
      p.smile += .59 * beat(t, 1.24, 1.53, 1.78, end)
      p.nod += .31 * beat(t, 1.38, 1.58, 1.61, 1.89)
      break
    }
    case 'recovered': case 'check':
      p.state = m.kind === 'recovered' ? '点头打气' : '短暂抬眸'
      look(k)
      p.nod += .35 * beat(t, .37, .62, .66, .91)
      p.smile += (m.kind === 'recovered' ? .88 : .47) * k
      break
    case 'think':
      p.state = '停笔思索'
      look(.61 * k)
      p.gazeX += .56 * k
      p.tilt += .26 * k
      p.brow -= .27 * k
      break
    case 'notes': {
      p.state = '连记几笔'
      const mark = beat(t, .23, .44, 1.23, 1.52)
      const y = 14 * mark - 10 * mark * Math.pow(Math.cos((t - .26) * 9.4), 6)
      const x = mark * (-6 + 14 * ease(t, .22, 1.34))
      const pen = p.writing ?? { x: 0, y: 0, lean: 0, contact: false }
      p.writing = { x: pen.x + x, y: pen.y + y, lean: pen.lean + .48 * k, contact: y >= 8 }
      p.gazeX += .012 * x
      break
    }
    case 'quota': {
      const weight = (m.strong ? 1 : .46) * k
      p.gazeX *= 1 - weight
      p.gazeY *= 1 - weight
      if (m.band === 'ample') {
        p.state = '额度充足'
        p.smile += .77 * weight
        p.drowsiness = (p.drowsiness ?? 0) + .23 * weight
        p.tilt += .31 * weight
        p.nod -= .31 * weight
      } else if (m.band === 'falling') {
        p.state = '垂眸思索'
        p.gazeX -= .72 * weight
        p.gazeY += .64 * weight
        p.tilt += .23 * weight
        p.smile -= .24 * weight
        p.brow -= .46 * weight
      } else if (m.band === 'low') {
        p.state = '余量偏低'
        p.drowsiness = (p.drowsiness ?? 0) + .39 * weight
        p.brow += .61 * weight
        p.smile -= .33 * weight
        p.nod += .36 * weight * beat(t, .36, .65, .7, .94)
        if (m.strong && k > .35) p.eyeAccent = 'remind'
      } else {
        p.state = '额度用尽'
        p.blink = Math.max(p.blink, weight * beat(t, .31, .54, .72, 1.06))
        p.nod += .34 * weight
        p.drowsiness = (p.drowsiness ?? 0) + .56 * weight
        p.brow -= .53 * weight
        p.smile -= .62 * weight
        p.tilt -= .39 * weight
        if (m.strong && k > .35) p.eyeAccent = 'resigned'
      }
    }
  }
}

export function gatherPages(c: CanvasRenderingContext2D, t: number, drop: number) {
  for (let i = 0; i < 3; i++) {
    const u = t - i * .105
    const opacity = beat(u, 0, .17, .76, 1.12)
    if (!opacity) continue
    const k = ease(u, .13, 1.08)
    c.save()
    c.globalAlpha = opacity
    c.translate(615 + (136 + 25*i) * (1-k), drop + 715 - (138 - i * 54) * (1-k) - 33*Math.sin(k*Math.PI))
    c.rotate((.49 - i * .53) * (1-k) - .16)
    c.scale(1 - .53*k, 1 - .53*k)
    c.lineWidth = 3.5
    c.strokeStyle = '#965766'
    c.fillStyle = '#fff4db'
    c.beginPath()
    c.moveTo(-30,-41); c.lineTo(13,-41); c.lineTo(30,-24)
    c.lineTo(30,41); c.lineTo(-30,41); c.closePath()
    c.fill(); c.stroke()
    c.fillStyle = '#b9687a'
    c.fillRect(-18,-19,21,5)
    c.fillStyle = '#c39d86'
    for (let j=0;j<3;j++) c.fillRect(-18,j*11-4, j === 2 ? 24 : 36,3)
    c.restore()
  }
}
