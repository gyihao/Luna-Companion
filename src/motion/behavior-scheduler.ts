// SPDX-License-Identifier: MPL-2.0
import type { SubagentCompletion } from '../shared/types'
import type { ShortTermMoodSnapshot } from './mood-state'

export type { SubagentCompletion } from '../shared/types'

// Inputs are already local, opt-in signals. No sensing, task ownership or timers here.
export interface BehaviorContext {
  hidden?: boolean
  locked?: boolean
  restMode?: import('./quiet-rest').RestMode
  doNotDisturb?: boolean
  interacting?: boolean
  working: boolean
  sharingPage?: boolean
  timer?: boolean
  desktop?: boolean
}

export function behaviorOwner(f: BehaviorContext) {
  if (f.hidden || f.locked || f.doNotDisturb) return 'quiet'
  if (f.interacting) return 'interaction'
  if (f.working && !f.sharingPage) return 'work'
  if (f.timer) return 'timer'
  if (f.desktop) return 'desktop'
  return f.working ? 'work' : 'idle'
}

type Owner = ReturnType<typeof behaviorOwner>
type Automatic = Exclude<Owner, 'quiet' | 'interaction'>
type Frame = BehaviorContext & {
  now: number // monotonic seconds, shared with DailyMoments
  mood: Readonly<ShortTermMoodSnapshot>
  holding?: boolean
  helpersReady?: boolean
  asahiEnabled?: boolean
  asahiCount: number
}

// 0 is a neutral nod as the last helper leaves. Never infer success from a count.
export type AsahiGlance = 0 | 1 | 2 | 3

type RewardContext = BehaviorContext & {
  now: number
  activeParents: ReadonlySet<string>
  holding: boolean
  asahiEnabled: boolean
  helpersReady: boolean
  mood: Readonly<ShortTermMoodSnapshot>
}

function openToAsahi({ phase, lastTouchAge }: Readonly<ShortTermMoodSnapshot>) {
  return lastTouchAge >= 1.2 && phase !== 'sulking' && phase !== 'miffed' && phase !== 'softening'
}

// Cooldowns are shared by the local actors. A daily gesture and an assistant
// glance have separate keys so the latter can never silence an approval cue.
export class BehaviorCooldowns {
  private readonly readyAt = new Map<string, number>()

  ready(key: string, now: number) { return now >= (this.readyAt.get(key) ?? -Infinity) }
  start(key: string, now: number, interval: number) { this.readyAt.set(key, now + interval) }
  clear() { this.readyAt.clear() }
}

export class BehaviorScheduler {
  private owner: Owner = 'quiet'
  private now?: number
  readonly cooldowns = new BehaviorCooldowns()
  private claimed = false
  private sharingPage = false
  private entered = false
  private previousCount?: number
  private completionSeq?: number
  private readonly attempted = new Set<string>()

  constructor(private readonly random: () => number = Math.random) {}

  // The first snapshot supplies the highest sequence, even for an empty history (0).
  // A late snapshot must never rewind a live stream.
  baseline(seq: number) {
    if (Number.isSafeInteger(seq) && seq >= 0 && seq > (this.completionSeq ?? -1))
      this.completionSeq = seq
  }

  endParent(id: string) {
    this.attempted.delete(id)
  }

  // Evaluate on delivery. The child may already have left the active count.
  // Consume even rejected events before looking at the actor or rolling the dice.
  reward(event: SubagentCompletion, f: RewardContext): boolean {
    const previous = this.completionSeq
    this.baseline(event.seq)
    if (previous === undefined || this.completionSeq === previous) return false

    const { parentId, workedSeconds } = event
    if (event.live !== true || event.outcome !== 'done' ||
        !Number.isFinite(workedSeconds) || workedSeconds < 5 ||
        typeof parentId !== 'string' || !parentId.trim() || parentId.startsWith('chat/') ||
        !f.activeParents.has(parentId) || behaviorOwner(f) !== 'work' || !f.holding ||
        !f.asahiEnabled || !f.helpersReady || !openToAsahi(f.mood) ||
        !Number.isFinite(f.now) || f.now < 0 || !this.cooldowns.ready('asahi-pat', f.now)) return false

    // Only a genuine opportunity spends this parent's first, more generous roll.
    const chance = this.attempted.has(parentId) ? .65 : .90
    if (!(this.random() < chance)) return false
    this.attempted.add(parentId)

    // A shared cooldown survives interruptions and parent changes. A simultaneous
    // count drop is part of the pat, never a second nod on the next frame.
    this.cooldowns.start('asahi-pat', f.now, 25 + 15 * this.random())
    this.cooldowns.start('asahi-glance', f.now, 3.6)
    this.claimed = true
    return true
  }

  encourage(f: {
    now: number
    activeParents: ReadonlySet<string>
    holding: boolean
    asahiEnabled: boolean
    helpersReady: boolean
    asahiCount: number
    teamAge: number
    mood: Readonly<ShortTermMoodSnapshot>
  } & BehaviorContext): boolean {
    if (behaviorOwner(f) !== 'work' || !f.holding || !f.asahiEnabled || !f.helpersReady ||
        f.asahiCount <= 0 || !Number.isFinite(f.teamAge) || f.teamAge < 45 ||
        !openToAsahi(f.mood) || !Number.isFinite(f.now) || f.now < 0 ||
        !this.cooldowns.ready('asahi-pat', f.now) ||
        !this.cooldowns.ready('asahi-encourage', f.now)) return false
    // Roll strictly once per eligible opportunity (never re-roll every frame on miss).
    this.cooldowns.start('asahi-encourage', f.now, 55 + 30 * this.random())
    if (!(this.random() < 0.55)) return false
    this.cooldowns.start('asahi-pat', f.now, 25 + 15 * this.random())
    this.claimed = true
    return true
  }

  claimPendingReward(parentId: string, f: RewardContext): boolean {
    if (!f.activeParents.has(parentId) || behaviorOwner(f) !== 'work' || !f.holding ||
        !f.asahiEnabled || !f.helpersReady || !openToAsahi(f.mood) ||
        !Number.isFinite(f.now) || f.now < 0 || !this.cooldowns.ready('asahi-pat', f.now)) return false
    this.cooldowns.start('asahi-pat', f.now, 25 + 15 * this.random())
    this.cooldowns.start('asahi-glance', f.now, 3.6)
    this.claimed = true
    return true
  }

  welcomePat(f: {
    now: number
    asahiEnabled: boolean
    mood: Readonly<ShortTermMoodSnapshot>
  } & BehaviorContext): boolean {
    if (behaviorOwner(f) === 'quiet' || !f.asahiEnabled || !openToAsahi(f.mood) ||
        !Number.isFinite(f.now) || f.now < 0 ||
        !this.cooldowns.ready('asahi-pat', f.now) ||
        !this.cooldowns.ready('asahi-welcome', f.now)) return false
    this.cooldowns.start('asahi-welcome', f.now, 18 + 8 * this.random())
    if (!(this.random() < 0.50)) return false
    this.cooldowns.start('asahi-pat', f.now, 25 + 15 * this.random())
    this.claimed = true
    return true
  }

  // The desktop can suspend animation frames while hidden. Invalidate the cue,
  // keeping cooldowns and the existing reader/mood intact.
  interrupt() {
    this.owner = 'quiet'
    this.entered = true
    this.previousCount = undefined
  }

  // One optional cue per frame. Call only for a fresh event. Keys name actions,
  // never sessions or individual tasks, so a new job cannot bypass the cooldown.
  claim(owner: Automatic, key: string, cooldown: number) {
    if (this.owner !== owner || this.claimed || this.now === undefined ||
        !Number.isFinite(cooldown) || cooldown < 0 ||
        !this.cooldowns.ready(key, this.now)) return false
    this.claimed = true
    this.cooldowns.start(key, this.now, cooldown)
    return true
  }

  claimBreak(key: 'stretch' | 'tea', cooldown: number) {
    return this.claim(this.sharingPage ? 'work' : 'idle', key, cooldown)
  }

  step(f: Frame) {
    this.sharingPage = !!(f.working && f.sharingPage)
    const gap = f.now - (this.now ?? f.now)
    if (gap < 0) this.cooldowns.clear() // a new timeline in an offline preview
    this.now = Number.isFinite(f.now) ? f.now : undefined
    const owner = this.owner = behaviorOwner(f)
    this.claimed = gap > 2 || gap < 0 || this.now === undefined

    const previous = this.previousCount
    const enabled = f.asahiEnabled !== false && owner !== 'quiet'
    const valid = Number.isSafeInteger(f.asahiCount) && f.asahiCount >= 0
    const onStage = f.working && f.holding !== false && f.helpersReady !== false
    // Record changes even during a touch or cooldown. On re-enable or wake,
    // establish a new baseline. Changing an existing +N only updates the slip.
    // Only the first pickup can reveal a new team. A gesture temporarily puts
    // the book away without ending the job or forgetting the current count.
    if (!f.working) this.entered = false
    else if (onStage || owner !== 'work' || !enabled || !valid || this.claimed) this.entered = true
    const count = this.entered ? Math.min(4, f.asahiCount) : 0
    this.previousCount = enabled && valid ? count : undefined
    const allowGlance = owner === 'work' && onStage && enabled && valid && !this.claimed &&
      openToAsahi(f.mood)
    let asahiGlance: AsahiGlance | undefined
    if (allowGlance && previous !== undefined && count !== previous &&
        this.claim('work', 'asahi-glance', 3.6)) {
      asahiGlance = Math.min(3, count) as AsahiGlance
    }
    return { owner, allowGlance, asahiGlance }
  }
}
