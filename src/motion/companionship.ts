// SPDX-License-Identifier: MPL-2.0
import type { CompanionshipContext, CompanionMessage, Rhythm } from '../shared/companionship'
import { gestures, type ReactionId } from '../shared/reaction-cues'
import { CompanionLines, eventLines, invitations, type CompanionEvent, type InvitationAction } from './companion-lines'
import type { Pose } from './behavior'
import { LifeMoment } from './life-moment'

type Channel = 'speech' | 'expression' | 'action'
const order: Channel[] = ['speech', 'action', 'expression']
type Frame = {
  blocked: boolean
  occupied: boolean
  event?: CompanionEvent
  manual?: boolean
  tea: boolean
}
type Host = {
  now?(): number
  show(message: CompanionMessage | null): boolean
  invite(action: InvitationAction): boolean
  perform(id: ReactionId): boolean
}
const gesturesForIdle = [gestures.listen, gestures.laugh, gestures.proud, gestures.shy, gestures.puzzled]

// Actor seconds, with one draw per opportunity and no deferred queue. An
// invitation references this actor only, never a chat request or IPC command.
export class Companionship {
  private life = new LifeMoment()
  private next: Partial<Record<Channel, { at: number; min: number; max: number }>> = {}
  private last?: number
  private recent: number[] = []
  private previous?: CompanionEvent
  private posture?: CompanionshipContext['posture']
  private nextLine?: { startedAt: number; duration: number; text: string; visible?: boolean; readyAt?: number }
  private invite?: { until: number; visible?: boolean }
  private look?: { at: number; side: number; smile: boolean }
  private lines: CompanionLines
  private prevGesture?: ReactionId
  private priority = 0
  private prevInvite?: InvitationAction
  private restUntil = 0
  private firstFrame?: number
  private speaking = false
  private localTurn?: number

  constructor(private host: Host, private random = Math.random) {
    this.lines = new CompanionLines(random)
  }

  private roll(chance: number) { return chance > 0 && this.random() * 100 < chance }
  private due(now: number, key: Channel, rhythm: Rhythm) {
    const { min, max, chance } = rhythm
    const next = this.next[key]
    if (next && next.min === min && next.max === max && now < next.at) return false
    this.next[key] = { min, max, at: now + min + this.random() * (max - min) }
    return !!next && next.min === min && next.max === max && this.roll(chance)
  }

  interrupt(newSelection = false) {
    // A second click can replay the same gesture without an idle frame.
    // Ordinary interruptions must still consume the old onset.
    if (newSelection) this.previous = undefined
    this.nextLine = this.look = this.invite = undefined
    if (this.speaking) this.host.show(null)
    this.speaking = false
  }

  // The current task, quiet state and age are checked again by the player
  // on click. A double-click or an old callback cannot accept a later offer.
  private offer(now: number, context: CompanionshipContext, tea: boolean): CompanionMessage {
    const options = (Object.keys(invitations) as InvitationAction[]).filter(key =>
      (tea || key !== 'tea') && key !== this.prevInvite)
    const action = options[Math.floor(this.random() * options.length)] ?? options[0]
    this.prevInvite = action
    const duration = Math.max(9, context.preferences.duration)
    const ticket = this.invite = { until: now + duration }
    const { label, lines } = invitations[action]
    return { text: this.lines.phrase(lines, context.userTitle), duration, invite: {
      label, respond: accept => {
        if (this.invite !== ticket) return
        const now = this.host.now?.() ?? this.last ?? Infinity
        this.interrupt()
        if (accept && ticket.until > now) this.host.invite(action)
        else this.restUntil = now + 90
      },
    } }
  }

  private speak(now: number, message: CompanionMessage) {
    if (!this.host.show(message)) { this.invite = this.nextLine = undefined; return }
    this.speaking = true
    this.recent.push(now)
  }

  private canSpeak(now: number, context: CompanionshipContext) {
    this.recent = this.recent.filter(time => now - time < 3600)
    const limit = context.preferences.hourlyLines
    return !context.muted && (limit === -1 || this.recent.length < limit)
  }

  // Light expressions keep their own lip timing. Count them against the
  // same limit without opening a second bubble through the companion host.
  claimLightLine(now: number, context: CompanionshipContext) {
    if (context.ownBubble || !this.canSpeak(now, context)) return false
    this.recent.push(now)
    return true
  }

  step(now: number, context: CompanionshipContext, { blocked, occupied, event, manual, tea }: Frame) {
    const prefs = context.preferences
    const gap = now - (this.last ?? now)
    this.firstFrame ??= now
    this.last = now
    const posture = context.posture
    const changed = !!posture && !!this.posture && posture !== this.posture && now - this.firstFrame > 2
    this.posture = posture
    const onset = event && event !== this.previous ? event : undefined
    this.previous = event
    const speech = context.localTurn === undefined ? this.due(now, 'speech', prefs.speech)
      : this.localTurn !== undefined && this.localTurn !== context.localTurn
    this.localTurn = context.localTurn
    let expression = this.due(now, 'expression', prefs.expression)
    let action = this.due(now, 'action', prefs.action)
    const living = this.life.step(now, context.life, !!(blocked || occupied || event || context.ownBubble))
    if (blocked || !Number.isFinite(now) || gap > 2 || gap < 0) {
      if (gap < 0) { this.recent = []; this.next = {}; this.restUntil = 0; this.firstFrame = now }
      this.interrupt()
      return
    }
    // A frame may run between requesting an invitation and React displaying
    // its buttons. Absence only means dismissal once they have appeared.
    if (this.invite) {
      if (now >= this.invite.until || (this.invite.visible && !context.ownBubble)) this.invite = undefined
      else if (context.ownBubble) this.invite.visible = true
    }
    if (this.speaking && !context.ownBubble && !this.invite) this.speaking = false
    if (this.nextLine) {
      if (context.ownBubble) {
        this.nextLine.visible = true
      } else if (this.nextLine.visible && this.nextLine.readyAt === undefined) {
        // If bubble 1 vanished much earlier than its duration, user dismissed or interrupted it -> cancel follow-up.
        const elapsed = now - this.nextLine.startedAt
        if (elapsed < Math.max(1.5, this.nextLine.duration * 0.55)) {
          this.nextLine = undefined
        } else {
          this.nextLine.readyAt = now + 0.85
        }
      }
    }
    if ((this.speaking || this.nextLine || this.invite) &&
        (context.muted || !prefs.hourlyLines || (this.invite && !prefs.invitations))) this.interrupt()
    if (now < this.restUntil && !manual) return
    if (living && !manual) {
      this.look = this.nextLine = undefined
      return
    }
    const due = this.nextLine && (
      this.nextLine.readyAt !== undefined
        ? now >= this.nextLine.readyAt
        : (!this.nextLine.visible && now >= this.nextLine.startedAt + this.nextLine.duration + 0.85)
    ) ? this.nextLine : undefined
    if (occupied || event || due) this.nextLine = undefined
    if (occupied || event) this.look = undefined
    if (context.ownBubble) return
    // Custom fixed intervals can land on the exact same frame forever.
    // Rotate that tie without replaying a second cue on the next tick.
    let say = speech
    if (!occupied && !event && !due && !this.nextLine && ((say && (action || expression)) || (action && expression))) {
      const ready = { expression, action, speech: say && !this.look && this.canSpeak(now, context) }
      const key = order.map((_, i) => order[(this.priority + i) % order.length]).find(key => ready[key])
      if (key) this.priority = (order.indexOf(key) + 1) % order.length
      say = key === 'speech'
      action = key === 'action'
      expression = key === 'expression'
    }
    if (manual && event) {
      if (onset && this.canSpeak(now, context))
        this.speak(now, { text: this.lines.phrase(eventLines[event], context.userTitle), duration: prefs.duration, localOnly: true, manual: true })
      return
    }
    if (speech || due || changed || onset) {
      if (this.canSpeak(now, context)) {
        const duration = prefs.duration
        const topic = changed ? posture : onset
        if (topic && this.roll(changed ? prefs.postureChance : prefs.actionLineChance))
          return this.speak(now, { text: this.lines.phrase(eventLines[topic], context.userTitle), duration, localOnly: true })
        if (!occupied && !event && !this.look) {
          if (due) return this.speak(now, { text: due.text, duration, localOnly: true })
          if (say && !this.nextLine) {
            if (prefs.invitations && this.roll(prefs.inviteChance))
              return this.speak(now, this.offer(now, context, tea))
            const thought = this.lines.thought(context.userTitle, context.tone, prefs.speech.max <= 90,
              this.roll(prefs.followChance), { asahiVisible: context.asahiVisible, furniture: context.furniture })
            if (thought.next) this.nextLine = { startedAt: now, duration, text: thought.next }
            return this.speak(now, { text: thought.text, duration, localOnly: context.localTurn !== undefined || !!thought.next })
          }
        }
      }
    }
    if (occupied || event || this.nextLine) { this.look = undefined; return }
    if (action) {
      const pool = gesturesForIdle.filter(id => id !== this.prevGesture)
      const id = pool[Math.floor(this.random() * pool.length)] ?? pool[0]
      if (this.host.perform(id)) { this.prevGesture = id; this.look = undefined; return }
    }
    if (expression && !this.look) this.look = { at: now, side: this.random() < .5 ? -1 : 1, smile: this.roll(55) }
  }

  // Only nudge the existing eyelid and gaze channels. Keep the original
  // iris, blink clock, breathing and both optional painted eyelid patches.
  apply(p: Pose, now: number) {
    this.life.apply(p, now)
    if (!this.look) return
    const { at, side, smile } = this.look
    const t = now - at
    if (t >= 2.2 || p.holding) { this.look = undefined; return }
    const k = Math.sin(Math.PI * t / 2.2) ** 2
    p.gazeX = p.gazeX * (1 - k) + (smile ? 0 : side * .75) * k
    p.tilt += side * k * .52
    p.nod -= k * .32
    p.smile += k * (smile ? .78 : .38)
    if (smile) {
      p.lidArt = 'gentle'
      p.blink = Math.max(p.blink, Math.min(1, k * 1.12))
    } else p.brow += k * .34
    p.state = smile ? '温柔笑眼' : '偏头侧眸'
  }
}

export function companionshipEvent(state: string, id?: ReactionId): CompanionEvent | undefined {
  if (state === '轻舒肩') return 'stretch'
  if (id !== undefined) return (Object.keys(gestures) as (keyof typeof gestures)[]).find(k => gestures[k] === id)
}
