// SPDX-License-Identifier: MPL-2.0
export type EntertainmentScene = 'music' | 'video' | 'game'
export type EntertainmentCue = Readonly<{
  scene: EntertainmentScene
  kind: 'expression' | 'action'
}>

type Frequency = {
  enabled: boolean
  expressionSeconds: number
  actionSeconds: number
  lineSeconds: number
}

export type EntertainmentSettings = Record<EntertainmentScene, Frequency> & {
  headphones: 'auto' | 'always' | 'off'
  noteSeconds: number
  hourlyLines: number
}

export interface EntertainmentInput {
  // Confirmed signals only. A manual choice needs no running detector.
  music?: boolean
  video?: boolean
  game?: boolean
  manual?: 'music' | 'video'
  blocked?: boolean // hidden, quiet, locked, etc.
  busy?: boolean // a higher-priority interaction, never our own bubble
  performing?: EntertainmentCue
  muted?: boolean
}

export interface EntertainmentFrame {
  scene?: EntertainmentScene
  watch?: 'game' | 'video'
  music: boolean
  headphones: boolean
  note: boolean
  cue?: EntertainmentCue
}

// The first beat follows a full interval. Consume a due beat even when a
// different scene or a higher-priority action has the stage. Never queue it.
class Beat {
  private interval = 0
  private next = 0

  take(now: number, seconds: number) {
    if (!(seconds > 0 && Number.isFinite(seconds))) {
      this.interval = 0
      return false
    }
    const due = this.interval === seconds && now >= this.next
    if (due || this.interval !== seconds) this.next = now + seconds
    this.interval = seconds
    return due
  }
}

class SceneClock {
  private expression = new Beat()
  private action = new Beat()
  private last?: EntertainmentCue['kind']
  lastLine = -Infinity

  step(now: number, settings: Frequency, active: boolean, available: boolean) {
    const expression = this.expression.take(now, active ? settings.expressionSeconds : 0)
    const action = this.action.take(now, active ? settings.actionSeconds : 0)
    if (!available || (!expression && !action)) return
    // Equal intervals must not starve either kind indefinitely.
    this.last = action && (!expression || this.last !== 'action') ? 'action' : 'expression'
    return this.last
  }
}

const scenes = ['game', 'video', 'music'] as const
const firstFrameLimit = 2

// Monotonic actor seconds. The owner of the player keeps the task, page,
// assistant formation and text. Only the current frame decides the base pose.
export class Entertainment {
  private readonly clocks = { game: new SceneClock(), video: new SceneClock(), music: new SceneClock() }
  private readonly notes = new Beat()
  private previous?: number
  private lastOffer = -Infinity
  private cue?: EntertainmentCue
  private pending = false
  private lineSeconds = 0
  private hourlyLines = 0
  private lines: number[] = []

  current(cue: EntertainmentCue) {
    return !!cue && this.cue === cue
  }

  // Call exactly on the first visible frame, after any borrow-hands transition.
  // An offer rejected by the player never spends the shared speech budget.
  shown(cue: EntertainmentCue, now: number): boolean {
    if (!this.current(cue) || !this.pending) return false
    this.pending = false
    if (!Number.isFinite(now) || now < this.lastOffer || now - this.lastOffer > firstFrameLimit) {
      this.cue = undefined
      return false
    }
    return this.line(cue.scene, now, false)
  }

  // An observed change of content is separate from periodic commentary,
  // but still honors mute, the local budget and any line still on screen.
  line(scene: EntertainmentScene, now: number, opening: boolean): boolean {
    const clock = this.clocks[scene]
    if (!Number.isFinite(now) || !(this.lineSeconds > 0) ||
        (!opening && now - clock.lastLine < this.lineSeconds) ||
        (opening && now - (this.lines.at(-1) ?? -Infinity) < 5)) return false
    this.lines = this.lines.filter(at => now - at < 3600)
    if (this.hourlyLines !== -1 && !(this.lines.length < this.hourlyLines)) return false
    this.lines.push(now)
    clock.lastLine = now
    return true
  }

  step(now: number, settings: EntertainmentSettings, input: EntertainmentInput): EntertainmentFrame {
    const valid = Number.isFinite(now) && now >= 0
    const gap = now - (this.previous ?? now)
    this.previous = valid ? now : undefined
    const open = valid && !input.blocked
    const active = {
      music: open && (input.manual === 'music' || (settings.music.enabled && !!input.music)),
      // Explicit listening corrects a misclassified video. Watching does
      // not suppress a separate music stream or a verified foreground game.
      video: open && (input.manual === 'video' || (!input.manual && settings.video.enabled && !!input.video)),
      game: open && settings.game.enabled && !!input.game,
    }
    const scene = scenes.find(key => active[key])
    const { music } = active
    const headphones = settings.headphones === 'always' || (settings.headphones === 'auto' && music)
    const clear = !input.busy && gap >= 0 && gap <= 2
    if (gap < 0) {
      this.lines = []
      this.lastOffer = -Infinity
      for (const key of scenes) this.clocks[key].lastLine = -Infinity
    }
    if (this.cue) {
      const rates = settings[this.cue.scene]
      const interval = this.cue.kind === 'action' ? rates.actionSeconds : rates.expressionSeconds
      if (!clear || this.cue.scene !== scene || !(interval > 0 && Number.isFinite(interval)) ||
          (this.pending && now - this.lastOffer > firstFrameLimit)) this.cue = undefined
    }
    const performing = input.performing && this.current(input.performing) ? input.performing : undefined
    const watch = !input.busy && performing?.kind !== 'action' && scene !== 'music' ? scene : undefined
    const note = this.notes.take(now, music && gap >= 0 ? settings.noteSeconds : 0) && clear
    const available = clear && !performing && now - this.lastOffer >= 3.6
    let cue: EntertainmentCue | undefined
    for (const key of scenes) {
      const kind = this.clocks[key].step(now, settings[key], active[key] && gap >= 0, available && scene === key)
      if (kind) {
        cue = this.cue = { scene: key, kind }
        this.pending = true
        this.lastOffer = now
      }
    }
    this.lineSeconds = scene && !input.muted ? settings[scene].lineSeconds : 0
    this.hourlyLines = Number.isFinite(settings.hourlyLines) ? Math.floor(settings.hourlyLines) : 0
    return { scene, watch, music, headphones, note, cue }
  }
}
