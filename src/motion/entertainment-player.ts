// SPDX-License-Identifier: MPL-2.0
import type { EntertainmentContext } from '../shared/entertainment'
import type { Pose } from './behavior'
import type { DailyMoments } from './daily'
import { Entertainment, type EntertainmentCue, type EntertainmentFrame } from './entertainment'
import { EntertainmentLines, entertainmentAct, type EntertainmentAct } from './entertainment-cues'
import { applyMusic, musicCut, musicDuration } from './entertainment-music'
import { applyWatch, watchGlanceDuration } from './entertainment-watch'
import type { ShortTermMoodSnapshot } from './mood-state'
import { loadMusicArt, type MusicArt, type MusicSheet } from './music-art'
import type { Portrait } from './portrait'
import type { reactionPlayer } from './reactions'
import type { Reading } from './reading'

type Take = { cue: EntertainmentCue; act: EntertainmentAct; start?: number; shown?: boolean }
type Conditions = {
  blocked: boolean
  busy: boolean
  canBorrow: boolean
  seated: boolean
  sceneChance?: number
  mood: ShortTermMoodSnapshot
}

// The clock offers one optional beat. The ordinary daily gate and the actual
// reaction stage still decide whether a drawing gets to appear.
export class EntertainmentPlayer {
  private clock = new Entertainment()
  private lines: EntertainmentLines
  private frame?: EntertainmentFrame
  private take?: Take
  private line?: { scene: EntertainmentCue['scene']; until: number }
  private watchStart?: number
  private noteStart?: number
  private loading = false
  private art?: MusicArt
  private wearing = false
  private cut?: { start: number; on: boolean }
  private currentScene?: EntertainmentCue['scene']
  private currentTitle?: string
  private titleSeenAt = -Infinity
  private lastPlaying = -Infinity
  private openingAt?: number
  private nextOpening = 0

  constructor(private reading: Reading, private daily: DailyMoments,
              private reactions: ReturnType<typeof reactionPlayer>, private sheet?: MusicSheet,
              private say?: (line: string | null) => void, private random = Math.random) {
    this.lines = new EntertainmentLines(random)
  }

  get watching() { return this.frame?.scene === 'video' || this.frame?.scene === 'game' }
  get active() { return !!this.take }
  get holdingPage() { return this.watching || this.active }
  get scene() { return this.frame?.scene }
  get inScene(): boolean { return !!this.scene }
  get configured() { return !!this.frame }

  private silence() {
    if (this.line) this.say?.(null)
    this.line = undefined
  }

  interrupt() {
    if (this.reactions.entertaining) this.reactions.entertainment()
    this.take = undefined
    this.silence()
  }

  clear(keepHeadset = false) {
    this.interrupt()
    this.frame = this.cut = this.watchStart = this.noteStart = undefined
    this.openingAt = this.currentTitle = undefined
    if (!keepHeadset) this.wearing = false
  }

  // Keep only the currently authorized label. The same session can briefly
  // pause or lose its title. Rapid skips restart one short settling period.
  private opening(now: number, context: EntertainmentContext, chance: number, busy: boolean) {
    const scene = this.frame?.scene
    if (!scene) {
      this.openingAt = undefined
      if (now - this.lastPlaying >= 8 || !context.settings.metadata) this.currentTitle = undefined
      if (now - this.lastPlaying >= 8) this.currentScene = undefined
      return false
    }
    const { settings, signal } = context
    const info = settings.metadata && scene !== 'game' ? signal.metadata : undefined
    const title = scene === 'game' ? signal.gameName :
      info?.scene === scene && typeof info.title === 'string' && info.title ?
        info.title + '\n' + (typeof info.artist === 'string' ? info.artist : '') : undefined
    const changed = this.currentScene !== scene || !!(title && this.currentTitle && this.currentTitle !== title)
    const gap = now - this.lastPlaying
    this.lastPlaying = now
    // Players may briefly publish an empty label while buffering. Compare
    // across that gap, but only speak the title from the current sample.
    if (title) this.titleSeenAt = now
    if (title || !settings.metadata || scene !== this.currentScene || now - this.titleSeenAt >= 8 || gap < 0)
      this.currentTitle = title
    this.currentScene = scene
    if (changed) {
      this.silence()
      this.openingAt = Math.max(now + 1.35, this.nextOpening)
    } else if (gap > 2 || gap < 0) this.openingAt = undefined
    if (busy || context.muted || !chance || !settings[scene].lineSeconds || !settings.hourlyLines) this.openingAt = undefined
    if (this.openingAt === undefined || now < this.openingAt) return false
    this.openingAt = undefined
    if (this.random() * 100 >= chance || !this.clock.line(scene, now, true)) return false
    this.nextOpening = now + 5
    this.line = { scene, until: now + (context.lineDuration ?? 4.6) }
    this.say?.(this.lines.opening(scene, {
      userTitle: context.userTitle, tone: context.tone, gameName: signal.gameName,
      allowMetadata: settings.metadata, metadata: info,
    }))
    return true
  }

  step(now: number, context: EntertainmentContext, { blocked, busy, canBorrow, seated, mood, sceneChance }: Conditions) {
    const { signal, settings, manual, muted } = context
    const frame = this.frame = this.clock.step(now, settings, {
      game: signal.game, music: signal.music, video: signal.video, manual, blocked,
      busy: busy || context.busy, muted: muted || !this.say,
      performing: this.take?.cue,
    })
    if (frame.headphones && this.sheet && !this.loading) {
      this.loading = true
      // Failed optional art falls back to the ordinary portrait and 08.
      void loadMusicArt(this.sheet).then(art => { this.art = art }, () => {})
    }
    if (!frame.music || !settings.noteSeconds) this.noteStart = undefined
    else if (frame.note) this.noteStart = now
    if (this.line && (muted || now >= this.line.until || frame.scene !== this.line.scene ||
        !settings[this.line.scene].lineSeconds || !settings.hourlyLines)) this.silence()

    const take = this.take
    if (take && (!this.clock.current(take.cue) || (take.act === 'M02' && !frame.headphones) ||
        (typeof take.act === 'number' && !this.reactions.entertaining))) this.interrupt()
    if (frame.watch && canBorrow && !busy) this.reading.borrowHands(true)
    if (sceneChance !== undefined && this.opening(now, context, sceneChance,
        busy || context.busy || !!this.take || canBorrow)) return
    const cue = frame.cue
    if (!cue || this.take || context.ownBubble || this.reading.borrowing && !this.reading.handsFree) return
    const canTouch = this.wearing && frame.headphones && (!seated || !!this.art?.draw)
    const act = entertainmentAct(cue, canTouch, this.random())
    // Use the timer's shared stage gate. Applying the ordinary gesture
    // cooldown as well would silently turn a five-second setting into ten.
    if (!this.daily.timer(now, mood)) return
    if (typeof act === 'number') {
      if (!this.reactions.entertainment(act)) return
    } else if (canBorrow && !this.reading.borrowHands()) return
    this.take = { cue, act }
  }

  // Set the portrait plate before either the regular gesture or the tea
  // overlay is drawn. The blink and spring affect the character, not the OS.
  prepare(portrait: Portrait, p: Pose, now: number) {
    const on = !!(this.frame?.headphones && this.art)
    if (on !== (this.cut?.on ?? this.wearing)) this.cut = on === this.wearing ? undefined : { start: now, on }
    let offset = 0
    if (this.cut) {
      const elapsed = now - this.cut.start
      const cut = musicCut(p, elapsed, on)
      if (cut.switched) this.wearing = on
      offset = cut.offsetY
      if (elapsed >= .42) this.cut = undefined
    }
    let touching = false
    const take = this.take
    if (take && (take.act === 'M02' || take.act === 'M03') &&
        !p.holding && (!this.reading.borrowing || this.reading.handsFree)) {
      take.start ??= now
      const t = now - take.start
      if (t >= musicDuration[take.act]) this.take = undefined
      else {
        const hand = applyMusic(p, take.act, t)
        touching = !!hand?.touching
        offset += hand?.offsetY ?? 0
      }
    }
    portrait.setMusic(this.wearing ? this.art : undefined, touching, offset)
  }

  watch(p: Pose, now: number, context: EntertainmentContext, seated: boolean, occupied: boolean) {
    const scene = this.frame?.watch
    if (!scene || occupied || p.holding || p.state !== '静静相伴' || this.reading.borrowing && !this.reading.handsFree) {
      this.watchStart = undefined
      return
    }
    this.watchStart ??= now
    let glance: number | undefined
    if (this.take?.act === 'V02') {
      this.take.start ??= now
      glance = now - this.take.start
      if (glance >= watchGlanceDuration) this.take = undefined
    }
    applyWatch(p, { scene, seated, inward: context.inward, seconds: now - this.watchStart, glance })
  }

  afterDraw(now: number, context: EntertainmentContext) {
    const take = this.take
    if (!take) return
    if (typeof take.act === 'number') {
      if (!this.reactions.entertaining) { this.take = undefined; return }
      if (this.reactions.activeCue?.source !== 'entertainment') return
    } else if (take.start === undefined || now - take.start < (take.act === 'M02' ? .12 : .07)) return
    if (take.shown) return
    take.shown = true
    if (!this.clock.shown(take.cue, now)) return
    this.nextOpening = now + 5
    this.line = { scene: take.cue.scene, until: now + (context.lineDuration ?? 4.6) }
    this.say?.(this.lines.pick(take.cue, {
      userTitle: context.userTitle, tone: context.tone, gameName: context.signal.gameName,
      allowMetadata: context.settings.metadata,
      metadata: context.settings.metadata && take.cue.scene !== 'game' ? context.signal.metadata : undefined,
    }))
  }

  note(now: number) {
    if (this.noteStart === undefined) return
    const elapsed = now - this.noteStart
    if (elapsed >= 0 && elapsed < musicDuration.note) return elapsed
    this.noteStart = undefined
  }
}
