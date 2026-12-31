// SPDX-License-Identifier: MPL-2.0
import type { Activity } from './behavior'
import { BehaviorCooldowns } from './behavior-scheduler'
import type { ShortTermMoodSnapshot } from './mood-state'
import type { AppScene } from '../shared/types'
import type { ReactionVariant } from './reactions/variants'
import { inTimeWindow } from '../shared/time-window'
import {
  concerned, indignant, laugh, listen, proud, puzzled, remind, shy, sleepy,
  type ReactionId,
} from '../shared/reaction-cues'

export type Moment = 'idle' | 'approach' | 'pat' | 'rub' | 'poke' | 'tease' |
  'sulk' | 'reconcile' | 'waiting' | 'error' | 'done' | 'concern'

export type DesktopSource = 'media' | 'scene'
const scenes: Record<AppScene, ReactionId> = { coding: puzzled, drawing: laugh, writing: proud, reading: listen }

export function scenePose(scene: AppScene | null): ReactionId | null {
  return typeof scene === 'string' && Object.hasOwn(scenes, scene) ? scenes[scene] : null
}

type Context = {
  activity?: Activity
  hour?: number
  seated?: boolean
  roll?: number
  nightWindow?: { startMin: number; endMin: number }
}

// The offline comparison sheet passes a fixed roll. The desktop supplies
// local time and a fresh roll only when there is an opening for a gesture.
export function chooseMoment(reason: Moment, {
  activity = 'natural', hour = 14, seated = false, roll = .25, nightWindow,
}: Context = {}): ReactionId | null {
  const night = nightWindow
    ? inTimeWindow(hour * 60, nightWindow.startMin, nightWindow.endMin)
    : (hour >= 23 || hour < 6)
  switch (reason) {
    case 'idle':
      if (night && roll < .66) return sleepy
      if (roll > .89 && activity !== 'quiet') return laugh
      return roll < (seated ? .22 : .47) ? proud : listen
    case 'approach': return roll < .48 ? laugh : null
    case 'pat': return roll < .68 ? shy : laugh
    case 'rub': return roll < .66 ? laugh : shy
    case 'poke': return puzzled
    case 'tease': return indignant
    case 'sulk': return indignant
    case 'reconcile': return roll < .55 ? shy : laugh
    case 'waiting': return remind
    case 'error': return roll < .55 ? indignant : remind
    case 'done': return roll < (activity === 'lively' ? .40 : .18) ? proud : null
    case 'concern': return roll < .46 ? concerned : null
  }
}

export function chooseMomentVariant(reason: Moment, id: ReactionId): ReactionVariant | undefined {
  if (reason === 'sulk' && id === indignant) return 'pout'
  if (reason === 'concern' && id === concerned) return 'comfort'
  if (reason === 'error' && id === indignant) return 'serious'
  return undefined
}

export function idleSeconds(activity: Activity, roll = .5) {
  if (activity === 'quiet') return 300 + 300*roll
  if (activity === 'lively') return 45 + 75*roll
  return 120 + 180*roll
}

type Frame = {
  now: number // monotonic seconds, not wall clock
  activity: Activity
  seated: boolean
  focusing?: boolean
  blocked: boolean
  reacting: boolean
  hovering: boolean
  speaking: boolean
  waiting: boolean
  phase: 'idle' | 'working' | 'ending'
  holding: boolean
  canBorrow?: boolean
  hour?: number
  nightWindow?: { startMin: number; endMin: number }
}
type Followup = Exclude<Moment, 'idle' | 'approach' | 'waiting'>

// This uses the player's clock. No background timer, catch-up on wake,
// transcript, or outbound event. At most one short-lived follow-up survives.
export class DailyMoments {
  private pending?: { reason: Followup; until: number }
  private nextIdle = 0
  private canApproach = 0
  private hoverStart?: number
  private waitingSeen = false
  private level?: Activity
  private previous?: number
  constructor(private random: () => number = Math.random, private cooldowns = new BehaviorCooldowns()) {}

  interrupt(waiting?: boolean) {
    this.pending = undefined
    this.nextIdle = 0
    this.hoverStart = undefined
    if (waiting !== undefined) this.waitingSeen = waiting
  }

  after(reason: Followup, now: number) {
    this.interrupt()
    // A successful round first gets the existing read / smile / leave beat.
    this.pending = { reason, until: now + (reason==='done' || reason==='concern' ? 4.4 : 2.9) }
  }

  private cool(id: ReactionId, now: number, group: 'daily' | 'desktop') {
    this.cooldowns.start('gesture/' + id, now, 10)
    this.cooldowns.start(group, now, 3.6)
  }

  // Don't displace a pending touch or work follow-up. A gap in animation
  // frames is never an invitation to catch up on past reminders.
  private open(now: number, mood: ShortTermMoodSnapshot) {
    return Number.isFinite(now) && this.previous !== undefined && now >= this.previous && now - this.previous <= 2 &&
      !this.pending && mood.lastTouchAge >= 1.2 && (mood.phase === 'calm' || mood.phase === 'warm') &&
      this.cooldowns.ready('return', now) && this.cooldowns.ready('daily', now) &&
      this.cooldowns.ready('desktop', now)
  }

  timer(now: number, mood: ShortTermMoodSnapshot): boolean {
    if (!this.open(now, mood)) return false
    this.interrupt()
    // The timer's raised finger must not spend the approval pose's cooldown.
    this.cooldowns.start('desktop', now, 3.6)
    return true
  }

  desktop(id: ReactionId, now: number, mood: ShortTermMoodSnapshot): boolean {
    if (!this.open(now, mood) || !this.cooldowns.ready('gesture/' + id, now)) return false
    this.interrupt()
    this.cool(id, now, 'desktop')
    return true
  }

  private schedule(f: Frame) {
    const span = idleSeconds(f.activity, this.random())
    this.nextIdle = f.now + span
    this.canApproach = f.now + .7*span
    this.level = f.activity
  }

  step(f: Frame) {
    const gap = f.now - (this.previous ?? f.now)
    this.previous = f.now
    if (!f.waiting) this.waitingSeen = false
    if (f.blocked || gap > 2 || gap < 0) {
      this.interrupt()
      this.waitingSeen = f.waiting
      return
    }
    if (this.pending && f.now > this.pending.until) this.pending = undefined
    let reason: Moment
    const ordinaryPage = f.phase === 'working' && f.canBorrow && !f.waiting
    if (f.phase === 'working' && !ordinaryPage) {
      // A touch may outlast one frame of pen recovery. Keep its original deadline.
      if (this.pending && f.holding && !f.waiting) return
      this.interrupt()
      if (!f.waiting || this.waitingSeen || !f.holding || f.reacting) return
      this.waitingSeen = true
      reason = 'waiting'
    } else {
      if ((!ordinaryPage && (f.phase !== 'idle' || f.holding)) || f.reacting) {
        this.nextIdle = 0
        return
      }
      if (this.pending) {
        reason = this.pending.reason
        this.pending = undefined
      } else {
        if (f.speaking || f.focusing) { this.interrupt(); return }
        if (!this.nextIdle || this.level !== f.activity) this.schedule(f)
        if (!f.hovering) this.hoverStart = undefined
        else this.hoverStart ??= f.now
        const approach = this.hoverStart !== undefined && f.now >= this.canApproach &&
          f.now - this.hoverStart >= .68 && f.now - this.hoverStart < 1.5 && f.activity !== 'quiet'
        if (!approach && f.now < this.nextIdle) return
        reason = approach ? 'approach' : 'idle'
      }
    }
    this.schedule(f)
    // Neither desktop source may consume an imminent approval glance.
    if (!this.cooldowns.ready('daily', f.now) || (reason !== 'waiting' && !this.cooldowns.ready('desktop', f.now))) return
    // Quiet still answers a touch through D03. Add a full pose sparingly.
    if (f.activity === 'quiet' && (reason === 'pat' || reason === 'rub' || reason === 'poke') &&
        this.random() >= .34) return
    let id = chooseMoment(reason, { activity: f.activity, seated: f.seated,
      hour: f.hour ?? new Date().getHours(), roll: this.random(), nightWindow: f.nightWindow })
    const cooling = (pose: ReactionId) => !this.cooldowns.ready('gesture/' + pose, f.now)
    if (id === null) return
    // An approval glance may still be on cooldown when the job fails.
    // Use the other error pose if free, without bypassing either cooldown.
    if (reason === 'error' && id === remind && cooling(id)) id = indignant
    if (cooling(id)) return
    this.cool(id, f.now, 'daily')
    const variant = chooseMomentVariant(reason, id)
    return variant ? { id, reason, variant } : { id, reason }
  }
}
