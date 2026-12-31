// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'
import type { TaskEvent } from './notebook'
import { closeFolio, closeSpan, stowAt, takeFolio } from './folio-motion'

type Phase = 'idle' | 'working' | 'ending'
type Mode = 'idle' | 'enter' | 'read' | 'react' | 'solve' | 'look' | 'cancel' | 'unknown' | 'error' | 'leave' | 'close'
const hz = 120
const h = 1 / hz
const takeTick = Math.ceil(.45 * hz), stowTick = Math.ceil(.37 * hz)
const mix = (a: number, b: number, f: number) => a + (b - a) * f
const ease = (start: number, end: number, value: number) => {
  const u = Math.min(1, Math.max(0, (value - start) / (end - start)))
  return u * u * (3 - 2 * u)
}
const blink = (time: number, start: number) =>
  ease(start, start + .081, time) * (1 - ease(start + .132, start + .277, time))

// Study 02 B. The far edge rises from below the supporting cuff, then
// settles twice. The book and pen share this turn, never the whole body.
function landing(t: number) {
  const pulse = (a: number, b: number, c: number) => ease(a, b, t) * (1 - ease(b, c, t))
  return -.054 * (1 - ease(0, .099, t)) + .018 * pulse(.022, .116, .23) - .009 * pulse(.155, .241, .396)
}

// A few small fixations across a line, then a slightly faster return to the
// next one. During an interruption the reading clock stays on the same word.
function fixations(seconds: number) {
  const t = seconds % 8.6
  return -.145 + .115 * ease(.76, .88, t) + .105 * ease(1.64, 1.77, t)
    - .224 * ease(2.98, 3.13, t) + .105 * ease(4.38, 4.51, t)
    + .119 * ease(5.31, 5.44, t) - .22 * ease(7.35, 7.49, t)
}

// Original tip (500,665), paper at y=672..684. The pen makes two short
// marks, breaks contact to find the next line, then writes a longer note.
// The sleeve, fingers and fountain pen are all from the registered painting.
const marks = [
  [.91, 0, 0], [1.08,-4,-5], [1.31,-5,10], [1.5,-2,15], [1.61,0,5],
  [1.74,1,11], [1.96,6,15], [2.09,7,4], [2.22,4,12], [2.4,9,10],
  [2.62,1,-4], [2.95,0,0],
  [4.67,0,0], [4.95,-4,-6], [5.22,-6,10], [5.46,-2,15], [5.61,1,7],
  [5.76,0,11], [6.11,8,14], [6.29,5,4], [6.46,4,13], [6.6,7,11],
  [6.85,0,-7], [7.34,0,0],
] as const

function noteAt(t: number) {
  for (let i = 1; i < marks.length; i++) {
    const [b, x1, y1] = marks[i]
    if (t > b) continue
    const [a, x0, y0] = marks[i - 1]
    const k = ease(a, b, t)
    return { x: mix(x0,x1,k), y: mix(y0,y1,k) }
  }
  return { x:0, y:0 }
}

export type Beat = 'read' | 'solve' | 'look'

/** Same performance in the editable KRA preview and in the desktop actor.
 * The eyes settle on a word before the lips turn. The chin follows the eyes. */
export class ReadingFace {
  private page = 1
  private nod = .88
  private smile = -.32
  private eyeX = -.145
  private line = 0
  private warmth = 0
  private beat: Beat = 'read'
  private elapsed = 0

  step(dt: number, beat: Beat, suspended = false) {
    if (this.beat !== beat) { this.beat = beat; this.elapsed = 0 }
    if (!suspended) {
      this.elapsed += dt
      if (beat === 'read') this.line += dt
    }
    const aim = beat === 'look' ? 0 : 1
    const turn = beat === 'solve' ? ease(.08, .63, this.elapsed) : 0
    const follow = (speed: number) => 1 - Math.exp(-dt * speed)
    this.page = mix(this.page, aim, follow(12))
    this.nod = mix(this.nod, aim * .88, follow(5))
    const mouth = beat === 'look' ? .28 : mix(-.32, .71, turn)
    this.smile = mix(this.smile, mouth, follow(beat === 'solve' ? 10 : 5.4))
    this.warmth = mix(this.warmth, turn, follow(6))
    this.eyeX = mix(this.eyeX, beat === 'read' ? fixations(this.line) : -.10 * aim, follow(18))
    return {
      page: this.page, reading: this.page,
      gazeX: this.eyeX, gazeY: this.page * (.974 + .018 * Math.sin(this.line * 1.28)),
      nod: this.nod - .086 * this.warmth, tilt: -.11 * this.nod,
      smile: this.smile, brow: -.08 * (this.page - this.warmth),
      drowsiness: .046 * this.warmth,
    }
  }
}

const titles: Record<Mode,string> = {
  close:'合起手账',
  idle:'静静相伴', enter:'垂眸取本', read:'垂眸读页', react:'抬眸回应',
  solve:'会心浅笑', look:'抬眸分享', cancel:'平静收尾', unknown:'停笔确认', error:'停下复核', leave:'收起手账',
}

// The pose is a registered cel. Expose it during the blink instead of
// interpolating sleeves, page edges or fingers. No timer invents task success.
export class Reading {
  private phase: Phase = 'idle'
  private mode: Mode = 'idle'
  private holding = false
  private ticks = 0
  private fraction = 0
  private active = new Set<string>()
  private ended = new Set<string>()
  private playing = false
  private borrowed = false
  private gestureShown = false
  private resumeTicks = 0
  private touched = false
  private interruption = 0
  private face = new ReadingFace()
  private expression = this.face.step(0, 'read')
  private weight = 0
  private lastGesture = false
  private noBook = false
  private responded = false
  private blinkAge = Infinity
  private headWeight = 0
  private lip = -.32
  private brow = -.08
  private penX = 0
  private penY = 0
  private heldTicks = 0
  private folioTilt = 0
  private lean = 0
  private result?: Exclude<TaskEvent, 'work'>
  private chatDone = false
  private lastHeld?: Pose
  private taking = false

  // A higher-priority action can borrow both hands at once. Never reopen
  // a half-closed book just to animate the old, quick stow on the way out.
  interruptClose() {
    if (this.mode !== 'close') return false
    this.idle()
    return true
  }

  // Keep live task IDs and the line being read. A visible reader stows the
  // book on a blink, without a result expression. While locked, settle even
  // if the system never delivers another animation frame until unlock.
  quiet(locked: boolean) {
    this.chatDone = false
    if (locked || this.phase === 'ending') this.releaseHands()
    if (this.phase === 'ending') {
      if (locked || !this.holding || this.mode === 'close') return this.idle()
      this.result = undefined
      this.responded = true
      if (this.mode !== 'leave') this.go('leave')
    } else if (locked && this.phase === 'working') {
      this.touched = this.taking = this.lastGesture = false
      this.interruption = 0
      if (this.mode === 'enter') {
        this.holding = true
        this.weight = this.headWeight = 1
        this.blinkAge = Infinity
        this.folioTilt = 0
        this.go('read')
      }
    }
  }

  // Only the immediately preceding, successful chat may substitute its
  // response for the generic completion smile. Never finish a platform task.
  handoffChat(): 'gesture' | 'reading' | undefined {
    if (!this.chatDone || this.borrowed) return
    this.chatDone = false
    if (this.active.size) return 'reading'
    if (this.phase !== 'ending' || this.result !== 'done') return
    this.responded = true
    if (this.holding) this.go('leave')
    else this.idle()
    return 'gesture'
  }

  // Plain page reading can lend the face and pause the pen. Keep the whole
  // take-out, closing and recovery beats exclusive.
  get canPausePage() {
    return this.phase === 'working' && this.mode === 'read' && this.holding && !this.taking &&
      !this.borrowed && !this.touched && !this.playing && this.interruption < .12
  }

  snapshot() {
    return { phase: this.phase, holding: this.holding, mode: this.touched ? 'react' as const : this.mode, demo: this.playing }
  }
  reset() {
    this.chatDone = false
    this.active.clear()
    this.ended.clear()
    this.idle()
    this.fraction = 0
    this.lastGesture = false
  }
  private go(mode: Mode) {
    this.mode = mode
    this.ticks = mode === 'read' ? this.resumeTicks : 0
    if (mode === 'read') this.resumeTicks = 0
  }

  // Let an action use both hands without ending the task or advancing the
  // line. Stretch starts from relaxed wrists. Tea and complete gesture cels
  // can carry the blink across the cut on the first frame without the book.
  get borrowing() { return this.borrowed }
  get handsFree() { return this.borrowing && this.mode === 'idle' }
  borrowHands(beforePickup = false) {
    if (this.borrowing) return true
    // A task arriving during V01 joins the live task set without first
    // flashing the book on screen. Release uses the normal pickup sequence.
    if (beforePickup && this.phase === 'working' && this.mode === 'enter' &&
        !this.holding && !this.playing && !this.touched) {
      this.borrowed = true
      this.taking = false
      this.weight = this.headWeight = 0
      this.go('idle')
      return true
    }
    if (!this.canPausePage) return false
    this.borrowed = true
    this.resumeTicks = this.ticks
    this.go('leave')
    return true
  }
  gestureDrawn(visible: boolean) {
    // A second borrower (stretch, watching) has its own return timing.
    this.gestureShown = visible && this.borrowed && !this.holding
  }
  releaseHands() {
    if (!this.borrowed) return
    this.borrowed = false
    const resumeAtCut = this.gestureShown && !this.holding
    this.gestureShown = false
    if (this.active.size) {
      this.noBook = this.responded = false
      this.go(this.holding ? 'read' : 'enter')
      if (resumeAtCut) {
        // The outgoing gesture already closed her eyes. Start on the
        // book side of that cut, without replaying the empty 450 ms lead.
        this.ticks = takeTick
        this.holding = true
        this.heldTicks = 1
        this.folioTilt = landing(0)
        this.weight = this.headWeight = .18
        this.penX = this.penY = this.lean = 0
        this.blinkAge = .1
        return true
      }
    } else if (this.result) {
      this.noBook = !this.holding
      this.responded = true
      this.go(this.result === 'done' ? 'look' : this.result)
    } else if (!this.holding) this.idle()
  }
  private idle() {
    this.lastHeld = undefined
    this.gestureShown = false
    this.borrowed = false
    this.resumeTicks = 0
    this.taking = false
    this.phase = 'idle'
    this.holding = this.playing = this.touched = false
    this.interruption = this.weight = 0
    this.result = undefined
    this.noBook = this.responded = false
    this.blinkAge = Infinity
    this.headWeight = 0
    this.lip = -.32
    this.brow = -.08
    this.penX = this.penY = this.lean = 0
    this.heldTicks = this.folioTilt = 0
    this.go('idle')
  }

  private turnFolio() {
    if (!this.holding) {
      this.heldTicks = this.folioTilt = 0
      return
    }
    // The reading clock pauses on touch. A book already in hand must
    // settle without freezing mid-swing or replaying the lift on release.
    if (this.mode === 'enter') {
      this.folioTilt = landing(this.heldTicks++ / hz)
    } else if (this.mode === 'leave' && (this.ticks - stowTick) / hz > -.176) {
      this.folioTilt = -.053 * ease(-.176, 0, (this.ticks - stowTick) / hz)
    } else if (this.folioTilt) {
      // A cancelled cut, renewed work or a change of action keeps the book.
      this.folioTilt *= .79
    }
    if (Math.abs(this.folioTilt) <= .0003) this.folioTilt = 0
  }

  private write(waiting: boolean) {
    const t = this.ticks / hz % 8.6
    // After an interruption the eyes must find the line before the tip
    // returns. Stop lateral travel straight away on an incoming result.
    const read = !waiting && this.mode === 'read' && !this.touched && this.interruption < .12
    const mark = read ? noteAt(t) : undefined
    const attention = read
      ? ease(.88,1.34,t) - ease(2.44,3.14,t) + ease(4.6,5.29,t) - ease(6.62,7.52,t) : 0
    this.lean = mix(this.lean, attention, 1 - Math.exp(-h * 8))
    this.penX = mix(this.penX, mark?.x ?? 0, 1 - Math.exp(-h * (read ? 27 : 8)))
    this.penY = mix(this.penY, mark?.y ?? 0, 1 - Math.exp(-h * (read ? 32 : 15)))
    if (Math.abs(this.penX)<.002) this.penX=0
    if (Math.abs(this.penY)<.002) this.penY=0
  }
  demo() {
    if (this.phase !== 'idle') return
    this.task('', 'work')
    this.playing = true
  }
  task(id: string, event: TaskEvent, folio = false) {
    this.chatDone = false
    if (event === 'work') {
      if (this.active.has(id) || this.ended.has(id)) return
      if (this.playing && id) { this.playing = false; this.active.delete('') }
      this.active.add(id)
      if (this.phase === 'working') return
      this.resumeTicks = 0
      this.taking = folio && !this.holding && !this.borrowed && !id.startsWith('chat/')
      this.lastHeld = undefined
      if (this.mode === 'close') {
        this.penX = this.penY = this.lean = this.folioTilt = 0
        this.blinkAge = Infinity
        if (!this.holding) this.weight = this.headWeight = 0
      }
      if (this.phase === 'idle') {
        this.face = new ReadingFace()
        this.expression = this.face.step(0, 'read')
      }
      this.phase = 'working'
      this.noBook = this.responded = false
      this.result = undefined
      if (this.borrowed) return
      this.go(this.holding ? 'read' : 'enter')
      return
    }
    if (event !== 'done' && event !== 'cancel' && event !== 'error' && event !== 'unknown') return
    if (this.playing && this.phase === 'ending' && !id && event === 'cancel') {
      this.playing = false
      if (this.mode !== 'leave') { this.result = 'cancel'; this.go('cancel') }
      return
    }
    if (!this.active.delete(id)) return
    this.chatDone = event === 'done' && id.startsWith('chat/')
    if (id) {
      this.ended.add(id)
      if (this.ended.size > 2048) this.ended.delete(this.ended.values().next().value!)
    }
    if (this.active.size) return
    if (event !== 'done') this.playing = false
    this.result = event
    this.phase = 'ending'
    this.resumeTicks = 0
    if (this.borrowed) return
    this.noBook = !this.holding
    this.responded = this.touched || this.lastGesture
    this.taking = false
    if (folio && id && !id.startsWith('chat/') && this.holding && this.lastHeld && !this.responded) {
      this.fraction = 0
      this.go('close')
      return
    }
    // A terminal event preempts the return to the page. A short request
    // never picks up the book just for the sake of putting it away again.
    this.go(event !== 'done' ? event : this.holding && !this.responded ? 'solve' : 'look')
  }

  private advance(reacting: boolean, waiting: boolean) {
    if (this.mode === 'idle') return
    if (this.mode === 'close') {
      this.ticks++
      this.holding = this.ticks / hz < stowAt
      if (this.ticks / hz >= closeSpan) this.idle()
      return
    }
    this.blinkAge += h
    // Finish an initiated blink independently of any task change. If the
    // touch preempted the cut, allow time to refocus and blink on return.
    if (reacting && !this.touched) {
      if (this.mode === 'enter' && !this.holding) this.ticks = Math.min(this.ticks, 22)
      if (this.mode === 'leave' && this.holding) this.ticks = Math.min(this.ticks, 13)
    }
    this.touched = reacting
    this.interruption = mix(this.interruption, reacting ? 1 : 0, 1 - Math.exp(-h * (reacting ? 15 : 8)))
    if (reacting && this.phase === 'ending') {
      this.responded = true
      if (this.mode === 'solve') this.go('look')
    }
    if (!reacting && !(waiting && this.mode === 'read')) {
      this.ticks++
      const t = this.ticks / hz
      switch (this.mode) {
        case 'enter':
          if (this.ticks === 41) this.blinkAge = 0
          if (this.ticks >= takeTick) this.holding = true
          if (t >= .89) this.go('read')
          break
        case 'read':
          if (this.playing && t >= 3.96) this.task('', 'done')
          break
        case 'solve':
          if (t >= 1.55) { this.go('look'); this.blinkAge = 0 }
          break
        case 'look': if (t >= 1.12) this.go('leave'); break
        case 'error': if (t >= 1.38) this.go('leave'); break
        case 'cancel': if (t >= .36) this.go('leave'); break
        case 'unknown': if (t >= .70) this.go('leave'); break
        case 'leave':
          if (this.ticks === 32 && this.holding) this.blinkAge = 0
          if (this.ticks >= stowTick) this.holding = false
          if (this.borrowed && t >= .58) {
            this.weight = this.headWeight = this.interruption = 0
            this.penX = this.penY = this.lean = 0
            this.go('idle')
            return
          }
          if (t >= .84) return this.idle()
          break
      }
    }
    this.turnFolio()
    const beat = this.borrowed || this.noBook || this.responded || this.mode === 'look' || this.mode === 'leave' && this.result === 'done' ? 'look' :
      this.mode === 'solve' ? 'solve' : 'read'
    this.expression = this.face.step(h, beat, reacting || waiting || this.mode === 'enter' || this.mode === 'leave')
    this.write(waiting)
    const inspect = !this.borrowed && this.result === 'error'
    const mouth = this.borrowed ? -.04 : inspect ? -.50 : this.result === 'cancel' ? -.12 :
      this.result === 'unknown' ? -.27 : this.expression.smile
    this.lip = mix(this.lip, mouth, 1 - Math.exp(-h * 22))
    this.brow = mix(this.brow, inspect ? -.68 : this.expression.brow, 1 - Math.exp(-h * 10))
    const lean = this.mode === 'enter' ? ease(.10, .45, this.ticks / hz) : 1
    this.headWeight = mix(this.headWeight, lean, 1 - Math.exp(-h * 12))
    const goal = this.mode === 'leave' || this.mode === 'enter' && this.ticks < 15 ? 0 : 1
    const speed = this.mode === 'leave' ? 4.8 : 7
    this.weight = mix(this.weight, goal, 1 - Math.exp(-h * speed))
  }

  step(dt: number, pose: Pose, reacting: boolean, waiting = false, loadingGesture = false): Pose {
    this.lastGesture = reacting
    if (reacting) this.taking = false
    if (reacting || pose.speech || pose.facePatch) this.interruptClose()
    if (this.mode === 'idle') return pose
    // Don't put the book away while its replacement is still decoding.
    if (dt > 0 && Number.isFinite(dt) && !(loadingGesture && this.mode === 'leave' && this.holding)) {
      const elapsed = Math.min(60, dt) * hz + this.fraction
      const count = Math.floor(elapsed + 1e-9)
      this.fraction = elapsed - count
      for (let i = 0; i < count; i++) this.advance(!this.borrowed && reacting, waiting && this.phase === 'working')
    }
    if (this.mode === 'close' && this.result && this.lastHeld) {
      const time = Math.round((this.ticks + this.fraction) * 1e6 / hz) / 1e6
      this.holding = time < stowAt
      return closeFolio(pose, time, this.result, this.lastHeld)
    }
    if (!this.weight) return pose
    const mode = this.mode
    const eyes = this.expression.page
    const k = this.weight * (1 - this.interruption)
    const body = this.expression
    const f: Pose = { ...pose, holding: this.holding }
    if (this.folioTilt) f.folioTilt = this.folioTilt
    f.page = f.reading = k * eyes
    f.gazeY = mix(pose.gazeY, body.gazeY, k)
    f.gazeX = mix(pose.gazeX, body.gazeX, k)
    if (mode === 'error' && !this.noBook && !this.responded) {
      // On failure check the line once, then settle. Never return to
      // reading if a result arrived while she was already looking up.
      const t = this.ticks / hz
      f.gazeX += k * (-.19 * ease(.1, .29, t) + .32 * ease(.65, .87, t) - .13 * ease(1, 1.35, t))
    }
    f.nod = mix(pose.nod, body.nod, k * this.headWeight)
    f.tilt = mix(pose.tilt, body.tilt, k * this.headWeight)
    if (this.holding && Math.max(Math.abs(this.penX),Math.abs(this.penY),this.lean) > .01) {
      f.writing = {
        x: this.penX, y: this.penY, lean: this.lean,
        contact: !waiting && mode === 'read' && !this.touched && this.penY >= 8,
      }
      f.nod += this.lean * .24
      f.tilt -= this.lean * .088
      f.gazeX = mix(f.gazeX, -.154 + this.penX * .008, k * this.lean * .76)
    }
    f.smile = mix(pose.smile, this.lip, k)
    f.brow = mix(pose.brow, this.brow, k)
    const t = this.ticks / hz
    if (mode === 'unknown') {
      const check = k * ease(.04, .29, t) * (1 - ease(.39, .69, t))
      f.gazeX += .33 * check
      f.nod -= .30 * check
      f.brow += .14 * check
    }
    if ((mode === 'error' || mode === 'leave' && this.result === 'error') &&
        !this.borrowed && !this.noBook && !this.responded) {
      // Let the softened gaze fade with the book instead of frowning again at the cut.
      const comfort = k * (mode === 'leave' ? 1 : ease(.74, 1.11, t))
      f.gazeY -= .82 * comfort
      f.page = Math.max(0, (f.page ?? 0) - .78 * comfort)
      f.reading = f.page
      f.nod -= .49 * comfort
      f.brow += .38 * comfort
      f.smile += .43 * comfort
    }
    f.drowsiness = mix(pose.drowsiness ?? 0, body.drowsiness, k)
    const cut = blink(this.blinkAge, 0)
    f.blink = pose.facePatch ? 0 : Math.max(pose.blink, cut)
    if (mode === 'enter' || mode === 'leave') f.nod += cut * .12 * (1 - this.interruption)
    f.state = this.touched ? (pose.state === '静静相伴' ? titles.react : pose.state) : titles[mode]
    if (this.taking) {
      const elapsed = mode === 'enter' ? t : t + .89
      if (elapsed >= 1.02) this.taking = false
      else takeFolio(f, elapsed)
    }
    if (this.phase === 'working' && this.holding) this.lastHeld = f
    return f
  }
}
