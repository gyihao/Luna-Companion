// SPDX-License-Identifier: MPL-2.0
import { Behavior, type Activity } from './behavior'
import { Portrait, W, type Zone } from './portrait'
import { bodyTarget } from './touch-zones'
import { Reading } from './reading'
import { FurnitureStage, type FurnitureLoader, type SeatResponse } from './furniture'
import { SceneTransition } from './transition'
import { SeatedBalance } from './seat-sway'
import type { FurnitureArt, FurnitureSettings } from '../shared/furniture'
import { drawBreath } from './folio-motion'
import { Attention } from './attention'
import { DailyMoments, scenePose, type DesktopSource } from './daily'
import { EntertainmentPlayer } from './entertainment-player'
import { Companionship, companionshipEvent } from './companionship'
import type { CompanionMessage, CompanionshipContext } from '../shared/companionship'
import { paintNotes } from './entertainment-music'
import type { EntertainmentContext } from '../shared/entertainment'
import { QuietRest } from './quiet-rest'
import { ReturnGreeting } from './return-greeting'
import { ShoulderStretch } from './shoulder-stretch'
import { WorkMoments, gatherPages, poseForWork } from './work-moments'
import { BehaviorScheduler, behaviorOwner, type BehaviorContext, type SubagentCompletion } from './behavior-scheduler'
import { AsahiTeam, drawAsahiLayer, drawAsahiSmokes, hitAsahi, loadAsahiFxImages, loadAsahiSprites, type AsahiConfig, type FxImages, type Helper } from './asahi'
import { AsahiSmartVisit } from './asahi-smart'
import { AsahiPat, paintPat, paintPatLines, poseForPat, resting, withdrawPat, type PatFrame } from './pat-asahi'
import type { TaskEvent } from './notebook'
import type { Sheet } from './pose-sheet'
import { reactionPlayer, type ReactionId } from './reactions'
import type { ReactionVariant } from './reactions/variants'
import { LightEffects, loadEffectSprites, type EffectMood, type EffectSprites, type EffectsManifest, type LightEffectsConfig, type ReactionEffectCue } from './effects'
import type { ExpressionPatches } from './expressions'
import { gestures as performances, validChoice } from '../shared/reaction-cues'
import type { FocusGesture } from '../shared/focus-timer'
import type { AppScene, MoodId, ReturnKind, WorkCue } from '../shared/types'

// A host can move a window and decide which of its pixels receive input.
// This component has no chat, capture, local storage or provider capability.
export interface MotionHost {
  hit(active: boolean): void
  dragStart(x: number, y: number): void
  dragMove?(dx: number, dy: number, cursor: { x: number; y: number }): void
  dragEnd(): void
  menu?(x: number, y: number, native: boolean): void
  onAction?(f: (id: string) => void): () => void
  onReaction?(f: (id: ReactionId | null, mood?: MoodId, variant?: ReactionVariant, source?: 'remark') => void, quiet: (mood: MoodId) => void): () => void
  onTask?(f: (id: string, event: TaskEvent) => void): () => void
  onWorkCue?(f: (cue: WorkCue) => void): () => void
  onSubagent?(receive: (event: SubagentCompletion) => void, baseline: (seq: number) => void): () => void
  // Only the desktop opts into unsolicited, entirely local movements.
  daily?(): {
    waiting: boolean; approval?: boolean; approvalPending?: boolean; blocked: boolean; quotaBlocked?: boolean; bubble: boolean
    returnBubble?: boolean; returnDisabled?: boolean; mediaDisabled?: boolean; sceneDisabled?: boolean
    focusing?: boolean; focusDisabled?: boolean; focusBubble?: boolean; autoStretch?: boolean
    autoTea?: boolean; teaRest?: 'running' | 'paused'
    stretchSeconds?: number; teaSeconds?: number
    nightWindow?: { startMin: number; endMin: number }
    entertainment?: EntertainmentContext
    companionship?: CompanionshipContext
  }
  startAsahiToss?(payload: import('../shared/types').AsahiTossStart): void
  moveAsahiToss?(pos: { screenX: number; screenY: number }): void
  releaseAsahiToss?(): void
  updateAsahiTossTarget?(pos: { returnX: number; returnY: number }): void
  cancelAsahiToss?(): void
  onAsahiTossCancelled?(cb: (tossId: number) => void): () => void
  onAsahiTossDone?(cb: (done: import('../shared/types').AsahiTossDone) => void): () => void
  entertainmentLine?(text: string | null): void
  companionLine?(message: CompanionMessage | null): boolean
  onReturn?(listener: (kind: ReturnKind) => boolean): () => void
  onMedia?(listener: (listen: boolean) => void): () => void
  onScene?(listener: (scene: AppScene | null) => void): () => void
  onFocus?(listener: (gesture: FocusGesture | null) => void): () => void
  touched?(id: string): void
  // Local, opt-in state only. Desktop sensing is not a work task.
  background?(): Pick<BehaviorContext, 'locked' | 'doNotDisturb' | 'restMode' | 'timer' | 'desktop'>
  onQuietChange?(listener: (quiet: boolean, locked: boolean) => void): () => void
  onDragCancel?(f: () => void): () => void
  onHoverPoint?(cb: (point: { x: number; y: number } | null) => void): () => void
  setWorkState?(phase: 'idle' | 'working' | 'ending', demo: boolean, handsAvailable: boolean): void
}

export interface PlayerOptions {
  loadFurniture?: FurnitureLoader
  furniture?(): FurnitureSettings | undefined
  seat?(): 'sit' | 'cross' | undefined
  onFurniture?(kind?: FurnitureArt): void
  host: MotionHost
  reactions?: Sheet['reactions']
  music?: Sheet['music']
  patches?: ExpressionPatches
  effects?: EffectsManifest
  effectsConfig?(): LightEffectsConfig | undefined
  asahi?: Sheet['asahi']
  asahiConfig?(): AsahiConfig | undefined
  asahiReady?(): void
  /** Only self-contained review pages can take over the frame clock. */
  preview?(tick: (dt: number) => void): void
  previewSpeech?(): number
  previewStill?(): boolean
  previewRaise?(): import('./raise-pen').RaiseKind | undefined
  hover?(over: boolean): void
  dragging?(drag: boolean): void
  doubleClick?(): void
  line(text: string): void
  allowLines?(): boolean
  activity?(): Activity | undefined
  userTitle?(): string | undefined
  action?(id: string): void
  selfTest?: boolean
}
type Press = {
  id: number; x: number; y: number; startX: number; startY: number
  lastX: number; lastY: number; zone: Zone; side: number
  mode: 'tap' | 'rub' | 'drag'; double: boolean; target?: Element | null
}
const gestures = new Set(['pat', 'poke', 'shy', 'smile', 'talk', 'sleepy', 'blink'])
const levels = new Set(['quiet', 'natural', 'lively'])
let nextTossId = 0

export function startPlayer(canvas: HTMLCanvasElement, portrait: Portrait, options: PlayerOptions) {
  const { host } = options
  const controller = new AbortController()
  const event = { signal: controller.signal }
  const brain = new Behavior(options.selfTest ? 20261227 : Date.now(), new Attention())
  const reading = new Reading()
  const chats = new Set<string>()
  const preview = options.selfTest && options.preview
  const scheduler = new BehaviorScheduler(preview ? () => .2 : () => Math.random())
  const rest = new QuietRest(options.selfTest ? () => .5 : Math.random)
  const greeting = host.onReturn && new ReturnGreeting(scheduler.cooldowns)
  let stretch: ShoulderStretch | undefined
  const moments = new WorkMoments(scheduler.cooldowns, preview ? () => .35 : Math.random)
  const parents = new Set<string>()
  let pat: AsahiPat | undefined
  let visitor = resting
  let lastPatBalance = 0
  const seatedBalance = new SeatedBalance()
  let patFront: HTMLCanvasElement | undefined
  let participant: Helper | undefined
  let participantDrop = 0
  let previewTime = 0
  const seconds = () => preview ? previewTime : performance.now() / 1000
  const asahi = options.asahi && new AsahiTeam(options.asahi.layout, options.selfTest ? () => .46 : Math.random)
  const smartVisit = new AsahiSmartVisit(options.selfTest ? () => .46 : Math.random)
  const transition = new SceneTransition(canvas)
  let helpers: Awaited<ReturnType<typeof loadAsahiSprites>> | undefined
  let helperFx: FxImages | undefined
  let helperLayer: CanvasRenderingContext2D | undefined
  let helperBackLayer: CanvasRenderingContext2D | undefined
  let backIdleSince: number | undefined
  let helperOffset = { x: 0, y: 0 }
  let lastTeam: ReturnType<AsahiTeam['step']> | undefined
  let teamActiveSince: number | undefined
  let pendingReward: { parentId: string; until: number } | undefined
  let lastFurnitureKind: FurnitureArt | undefined
  let deskWorking = false
  let tossedSlot: { slot: number; tossId: number; lastX: number; lastY: number } | undefined
  let grabGlance: { gx: number; gy: number; until: number; cooldownUntil: number } = { gx: 0, gy: 0, until: 0, cooldownUntil: 0 }
  let asahiPress: { id: number; slot: number; helper: Helper; startX: number; startY: number; dragging: boolean; target?: Element | null } | undefined
  function dropAsahiPress() {
    const old = asahiPress
    asahiPress = undefined
    if (old?.target?.hasPointerCapture?.(old.id)) old.target.releasePointerCapture(old.id)
  }
  function cancelFlight(notify: boolean) {
    if (!tossedSlot) return
    asahi?.setTossed(tossedSlot.slot, false)
    tossedSlot = undefined
    if (notify) host.cancelAsahiToss?.()
  }
  const offTossCancel = host.onAsahiTossCancelled?.(id => {
    if (id !== tossedSlot?.tossId) return
    if (asahiPress?.dragging) dropAsahiPress()
    cancelFlight(false)
    locate()
  })
  const offAsahiTossDone = host.onAsahiTossDone?.(done => {
    if (!asahi || !tossedSlot || done.slot !== tossedSlot.slot || done.tossId !== tossedSlot.tossId) return
    tossedSlot = undefined
    const rect = canvas.getBoundingClientRect()
    const artX = rect.width > 0 ? (done.returnX - window.screenX - rect.left) * W / rect.width : 540
    const artY = rect.height > 0 ? (done.returnY - window.screenY - rect.top) * portrait.height / rect.height : 500
    // Subtract portrait.drop so finishToss stores upper-body-relative y (avoids double-drop teleport in seated postures).
    asahi.finishToss(done.slot, artX, artY - portrait.drop)
    const now = seconds()
    const work = reading.snapshot()
    const cfg = options.asahiConfig?.()
    const ui = host.daily?.()
    if (!press && !pat && cfg?.enabled && !cfg.hidden && !document.hidden &&
        !reactionBlocked() && !chats.size && !reactions?.active && !greeting?.active &&
        !ui?.blocked && !ui?.waiting && !ui?.approvalPending &&
        scheduler.welcomePat({
          ...host.background?.(), now, asahiEnabled: !!cfg.enabled,
          working: work.phase === 'working', mood: brain.moodSnapshot(),
        })) {
      const returnedHelper: Helper = {
        slot: done.slot, x: artX, y: artY, face: 'happy', alpha: 1, angle: 0, scale: 1, sx: 1, sy: 1,
        exploring: false, layer: 'front',
      }
      if (!deskWorking && !furniture?.current && options.asahi?.pat && patFront &&
          work.phase === 'working' && work.mode === 'read' && work.holding) {
        daily?.interrupt()
        pat = new AsahiPat('welcome', returnedHelper, portrait.drop, options.asahi.pat, 'welcome')
        recent = performance.now()
      } else {
        asahi.hopSpin(done.slot)
        lightExpr = { kind: 'proud', until: now + 2.2 }
      }
    }
  })
  let decoding = false
  async function prepareArm() {
    const art = options.asahi?.pat
    if (!art) return
    const image = new Image()
    image.src = art.src
    await image.decode()
    if (controller.signal.aborted || image.naturalWidth !== art.width || image.naturalHeight !== art.height) return
    patFront = portrait.preparePat(image, art.x, art.y)
  }
  function requestHelpers() {
    if (decoding || !options.asahi) return
    decoding = true
    const arm = prepareArm().catch(() => undefined)
    const fxLoad = loadAsahiFxImages(options.asahi).catch(() => undefined)
    loadAsahiSprites(options.asahi).then(async images => {
      if (controller.signal.aborted) return
      helpers = images
      helperFx = await fxLoad
      await arm
      if (!controller.signal.aborted) options.asahiReady?.()
    }, () => { /* Optional art must not take down the portrait or retry every frame. */ })
  }
  if (preview && options.asahiReady) requestHelpers()
  function removeBackLayer() {
    backIdleSince = undefined
    if (!helperBackLayer) return
    const back = helperBackLayer.canvas
    back.remove()
    back.width = back.height = 1
    helperBackLayer = undefined
  }
  function removeHelpers() {
    participant = undefined
    lastTeam = undefined
    if (helperLayer) {
      const layer = helperLayer.canvas
      layer.remove()
      layer.width = layer.height = 1
      helperLayer = undefined
    }
    removeBackLayer()
  }
  function asahiViewport(bubbleVisible?: boolean) {
    const rect = typeof canvas.getBoundingClientRect === 'function'
      ? canvas.getBoundingClientRect()
      : { width: 0, height: 0, left: 0, right: 0, top: 0 }
    const scale = rect.width > 0 ? W / rect.width : 1
    const safePad = 64
    const rawL = rect.width > 0 ? Math.max(0, Math.min(820, Math.round(rect.left * scale) - safePad)) : 0
    const rawR = rect.width > 0 ? Math.max(0, Math.min(820, Math.round((window.innerWidth - rect.right) * scale) - safePad)) : 0
    const rawT = rect.width > 0 ? Math.max(0, Math.min(260, Math.round(rect.top * scale) - safePad)) : 0
    const padL = options.selfTest ? 0 : rawL
    const padR = options.selfTest ? 0 : rawR
    const padT = options.selfTest ? 0 : rawT
    return {
      padL, padR, padT, clipTop: !!bubbleVisible && padT > 0,
      bounds: {
        minX: 120 - padL,
        maxX: W - 120 + padR,
        minY: bubbleVisible ? 140 : 140 - padT,
        maxY: portrait.height - 130,
      },
    }
  }
  function paintHelpers(team: ReturnType<AsahiTeam['step']>, beat: PatFrame, vp: ReturnType<typeof asahiViewport>) {
    if (options.selfTest) canvas.dataset.asahi = JSON.stringify(team)
    lastTeam = team
    if (!options.asahi || !helpers || (!team.visible && !beat.active)) { removeHelpers(); return }
    const targetX = -13 + 141, targetY = 580 + portrait.drop + 136
    const ready = team.slots.filter(s => s.alpha > .9)
    participant = ready.sort((a, b) => Math.hypot(a.x - targetX, a.y - targetY) - Math.hypot(b.x - targetX, b.y - targetY))[0]
    participantDrop = portrait.drop
    const totalW = W + vp.padL + vp.padR
    const totalH = portrait.height + vp.padT
    helperOffset = { x: vp.padL, y: vp.padT }
    const rect = canvas.getBoundingClientRect()
    const cssScale = rect.width > 0 ? rect.width / W : 0
    const ensureLayer = (existing: CanvasRenderingContext2D | undefined, zIndex: string, attr: string) => {
      let ctx = existing
      if (!ctx) {
        const layer = document.createElement('canvas')
        layer.setAttribute('aria-hidden', 'true')
        layer.dataset[attr] = 'true'
        Object.assign(layer.style, {
          position: 'absolute', pointerEvents: 'none', left: '50%',
          top: '0', zIndex,
        })
        ctx = layer.getContext('2d')!
        canvas.parentElement?.append(layer)
      }
      const el = ctx.canvas
      if (el.width !== totalW) el.width = totalW
      if (el.height !== totalH) el.height = totalH
      // The bubble changes the flight ceiling and clipping, never the backing size.
      el.style.clipPath = vp.clipTop ? `inset(${vp.padT * cssScale}px 0 0)` : ''
      if (cssScale > 0 && (vp.padL || vp.padR || vp.padT)) {
        el.style.width = `${totalW * cssScale}px`
        el.style.height = `${totalH * cssScale}px`
        el.style.top = `${-vp.padT * cssScale}px`
        el.style.transform = `translateX(${((vp.padR - vp.padL) * 0.5 * cssScale) - totalW * 0.5 * cssScale}px)`
      } else {
        el.style.width = canvas.style.width
        el.style.height = '100%'
        el.style.top = '0'
        el.style.transform = 'translateX(-50%)'
      }
      return ctx
    }
    helperLayer = ensureLayer(helperLayer, '3', 'asahiLayer')
    const hasBackArt = team.slots.some(s => s.layer === 'back') || team.smokes.some(p => p.layer === 'back')
    if (hasBackArt) {
      backIdleSince = undefined
      helperBackLayer = ensureLayer(helperBackLayer, '0', 'asahiBackLayer')
      drawAsahiLayer(helperBackLayer, helpers, team, options.asahi.layout, 'back', helperOffset)
      drawAsahiSmokes(helperBackLayer, helperFx, team.smokes, helperOffset, 'back')
    } else if (helperBackLayer) {
      if (backIdleSince === undefined) {
        backIdleSince = seconds()
        helperBackLayer.clearRect(0, 0, helperBackLayer.canvas.width, helperBackLayer.canvas.height)
      } else if (seconds() - backIdleSince >= 3) removeBackLayer()
    }
    // Always draw ONLY front slots & front smokes on helperLayer (z-index: 3) so back layer never leaks in front.
    drawAsahiLayer(helperLayer, helpers, team, options.asahi.layout, 'front', helperOffset)
    drawAsahiSmokes(helperLayer, helperFx, team.smokes, helperOffset, 'front')
    if (patFront && beat.active) {
      helperLayer.save()
      helperLayer.translate(helperOffset.x, helperOffset.y)
      paintPat(helperLayer, beat, helpers, patFront, portrait.drop, portrait.upperMotion)
      helperLayer.restore()
    }
  }
  let notified = ''
  let point: { x: number; y: number } | undefined
  let press: Press | undefined
  let pending: { x: number; y: number; at: number; side: number } | undefined
  let lastHit: boolean | undefined, lastHover = false
  let tapTimer = 0, rubTimer = 0, raf: number | undefined, last = performance.now()
  let speech = true, line = '', recent = last
  const probe = location.search === '?startup=1'
  let frames = 0
  let quiet = false, locked = false
  function freePage() {
    const ui = host.daily?.()
    return parents.size > 0 && !chats.size && !ui?.waiting && !ui?.approvalPending &&
      (reading.canPausePage || reading.borrowing)
  }
  function freeHands() {
    return reading.snapshot().phase === 'idle' || (reading.borrowHands() && reading.handsFree)
  }
  const reactions = options.reactions ? reactionPlayer(canvas,portrait,reading,options.reactions,options.patches,
    preview ? () => previewTime * 1000 : undefined, host.daily ? scheduler : undefined, freePage) : undefined
  const tea = reactions?.tea
  const daily = host.daily && reactions ? new DailyMoments(Math.random, scheduler.cooldowns) : undefined
  const companion = daily && reactions ? new EntertainmentPlayer(reading, daily, reactions,
    options.music, host.entertainmentLine, preview ? () => .25 : Math.random) : undefined
  const proactive = daily && reactions && host.companionLine ? new Companionship({
    now: seconds,
    show: host.companionLine,
    invite(action) {
      const ui = host.daily?.()
      const bg = host.background?.()
      if (controller.signal.aborted || !ui?.companionship?.preferences.invitations || ui.companionship.muted ||
          bg?.doNotDisturb || bg?.locked || ui.focusing || ui.blocked || ui.waiting || ui.approvalPending ||
          reading.snapshot().phase !== 'idle' || reactionBlocked() || reactions.active ||
          tea?.active || stretch?.active || moments.active || companion?.scene || brain.napping) return false
      handleAction(action)
      return true
    },
    perform(id) {
      if (!daily.timer(seconds(), brain.moodSnapshot())) return false
      reactions.daily(id, 'idle')
      recent = performance.now()
      return reactions.active
    },
  }, preview ? () => .25 : Math.random) : undefined
  const fx = options.effects ? new LightEffects(options.selfTest ? 20261228 : Date.now()) : undefined
  let fxCanvas: HTMLCanvasElement | undefined
  let fxCtx: CanvasRenderingContext2D | undefined
  let fxSprites: EffectSprites | undefined
  let fxLoading = false
  let fxLastCfg: string | undefined
  let fxLastReactionToken = ''
  let fxLastExprToken = ''
  function mapReactionCue(id: ReactionId, variant?: ReactionVariant): ReactionEffectCue | undefined {
    if (id === 6) return 'laugh'
    if (id === 3) return variant === 'comfort' ? 'comfort' : 'cheer'
    if (id === 0) return 'happy'
    if (id === 1) return 'shy'
    if (id === 2) return variant === 'eureka' ? 'eureka' : undefined
    if (id === 4) return variant === 'smug' ? 'smug' : undefined
    return undefined
  }
  function triggerFx(cue: ReactionEffectCue, dedupeKey?: string) {
    if (!fx || quiet || document.hidden) return
    const work = reading.snapshot()
    fx.triggerReaction(cue, portrait.drop, reactions?.activeId, work.holding, dedupeKey)
  }
  function ensureFxSprites() {
    if (fxSprites || fxLoading || !options.effects) return
    fxLoading = true
    loadEffectSprites(options.effects).then(
      loaded => { fxSprites = loaded },
      () => { fxLoading = false },
    )
  }
  function ensureFxCanvas() {
    if (!fxCanvas) {
      fxCanvas = document.createElement('canvas')
      fxCanvas.setAttribute('aria-hidden', 'true')
      fxCanvas.dataset.effects = 'true'
      Object.assign(fxCanvas.style, {
        position: 'absolute', pointerEvents: 'none', left: '50%',
        transform: 'translateX(-50%)', top: '0', height: '100%', zIndex: '2',
      })
      fxCtx = fxCanvas.getContext('2d')!
    }
    if (!fxCanvas.isConnected && canvas.parentElement) canvas.parentElement.append(fxCanvas)
    if (fxCanvas.width !== W) fxCanvas.width = W
    if (fxCanvas.height !== portrait.height) fxCanvas.height = portrait.height
    if (fxCanvas.style.width !== canvas.style.width) fxCanvas.style.width = canvas.style.width
    return fxCtx!
  }
  let previousPlate = portrait.lowerPlate
  let externalSince: number | undefined

  function input(hit: boolean, hover: boolean) {
    if (lastHit !== hit) { lastHit = hit; host.hit(hit) }
    if (lastHover !== hover) { lastHover = hover; options.hover?.(hover) }
  }
  // Recheck stationary pointers after each drawn frame. A hair tip can move
  // away from the cursor without another OS mousemove event.
  function locate() {
    if (!point) {
      input(!!press, false)
      brain.look(0, 0, false)
      return
    }
    const { x, y } = point
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const px = (x - rect.left) * W / rect.width, py = (y - rect.top) * portrait.height / rect.height
    const ui = !!document.elementFromPoint(x, y)?.closest('[data-interactive="true"]')
    const z = furniture?.hit(x, y) ?? reactions?.hit(px,py) ?? portrait.hit(px, py)
    const overAsahi = !ui && !!options.asahi && !!lastTeam?.visible && !!hitAsahi(lastTeam, options.asahi.layout, px, py)
    const hover = !ui && (z.zone !== 'empty' || overAsahi)
    input(!!press || !!asahiPress || ui || hover, hover)
    const cursor = (press?.mode === 'drag' || asahiPress?.dragging) ? 'grabbing' : overAsahi ? 'grab' : !hover ? 'default' : bodyTarget(z.zone) ? 'grab' : 'pointer'
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor
    if (options.selfTest) canvas.dataset.zone = z.zone
    const [dx, dy] = portrait.faceOffset
    // Transparent margins within the portrait still count. The extra
    // window space reserved for panels is outside her field of attention.
    const inside = px >= 0 && px < W && py >= 0 && py < portrait.height
    if (!press && !ui && inside) brain.look((px - 560 - dx) / 460, (py - 265 - dy - portrait.drop) / 510, true)
    else brain.look(0, 0, false)
    return ui ? undefined : z
  }
  const act = (id: string, side = 0) => { recent = performance.now(); brain.act(id, side) }
  const clearTap = () => { clearTimeout(tapTimer); pending = undefined }
  function release(fire: boolean) {
    clearTimeout(rubTimer)
    if (!fire) clearTap()
    const old = press
    if (!old) return
    press = undefined
    if (old.target instanceof Element && old.target.hasPointerCapture?.(old.id)) old.target.releasePointerCapture(old.id)
    else if (canvas.hasPointerCapture(old.id)) canvas.releasePointerCapture(old.id)
    if (old.mode === 'drag') {
      host.dragEnd()
      options.dragging?.(false)
    } else if (old.mode === 'rub') {
      act('release', old.side)
    } else if (fire) {
      interruptForTap()
      if (old.zone === 'head' || old.zone === 'cheek') {
        const touch = old.zone === 'head' ? 'pat' : 'poke'
        act(touch, old.side)
        host.touched?.(touch)
      } else if (old.double) {
        if (options.doubleClick) options.doubleClick()
        else act('talk', old.side)
      } else {
        pending = { x: old.startX, y: old.startY, at: performance.now(), side: old.side }
        const action = old.zone === 'body' ? 'tap' : old.zone
        tapTimer = window.setTimeout(() => {
          pending = undefined
          act(action, old.side)
          host.touched?.(action)
        }, 320)
      }
    }
    if (fire && (old.mode === 'tap' || old.mode === 'rub') && old.zone === 'head' && !document.hidden) {
      const mood = brain.moodSnapshot()
      if (brain.justReconciled) triggerFx('reconcile', 'reconcile:' + Math.floor(performance.now() / 600))
      else if (!brain.guarded && mood.phase !== 'sulking' && mood.phase !== 'softening') {
        triggerFx('pat', 'pat:' + Math.floor(performance.now() / 600))
      }
    }
    if (daily && fire && !furniture?.current && (reading.snapshot().phase === 'idle' || parents.size) && !document.hidden) {
      const now = seconds()
      const mood = brain.moodSnapshot()
      if (old.mode === 'tap' && old.zone === 'cheek')
        daily.after(mood.phase === 'sulking' ? 'sulk' : brain.guarded ? 'tease' : 'poke', now)
      if ((old.mode === 'tap' || old.mode === 'rub') && old.zone === 'head') {
        if (brain.justReconciled) daily.after('reconcile', now)
        else if (!brain.guarded) daily.after(old.mode === 'rub' || brain.affectionate ? 'rub' : 'pat', now)
      }
    }
    locate()
  }
  function interruptForTap() {
    if (furniture?.supportsTouch) furniture.clock.acknowledgeTouch(seconds())
    else furniture?.clock.interrupt()
    brain.interruptInteraction()
    companion?.interrupt()
    stretch?.interrupt()
    greeting?.interrupt()
    daily?.interrupt()
    reactions?.stop()
  }
  function beginRub() {
    if (!press || press.mode !== 'tap' || press.zone !== 'head') return
    interruptForTap()
    press.mode = 'rub'
    act('rub', press.side)
    host.touched?.('rub')
  }
  function beginDrag() {
    if (!press || press.mode !== 'tap') return
    clearTimeout(rubTimer)
    press.mode = 'drag'
    host.dragStart(press.x, press.y)
    options.dragging?.(true)
  }
  function motion(e: MouseEvent) {
    if (locked) return
    point = { x: e.clientX, y: e.clientY }
    if (asahiPress) {
      if (!(e.buttons & 1)) {
        if (asahiPress.dragging) host.releaseAsahiToss?.()
        dropAsahiPress()
        locate()
        return
      }
      const dx = e.screenX - asahiPress.startX, dy = e.screenY - asahiPress.startY
      if (!asahiPress.dragging && Math.hypot(dx, dy) > 6 && host.startAsahiToss && asahi) {
        asahiPress.dragging = true
        const rect = canvas.getBoundingClientRect()
        const baseScale = rect.width > 0 ? (rect.width / W) * (options.asahi?.layout.normalTileSize[0] ?? 282) / 96 : 1
        const startScale = baseScale * (asahiPress.helper.scale || 1)
        const returnX = window.screenX + rect.left + (asahiPress.helper.x / W) * rect.width
        const returnY = window.screenY + rect.top + (asahiPress.helper.y / portrait.height) * rect.height
        // Only one overlay can fly. A new grab retires the earlier flight even
        // when the old completion is still in the IPC queue.
        cancelFlight(true)
        asahi.setTossed(asahiPress.slot, true)
        tossedSlot = { slot: asahiPress.slot, tossId: ++nextTossId, lastX: returnX, lastY: returnY }
        // One-shot grab glance toward grabbed plush (shared cooldown, no continuous tracking, no forced speech).
        const now = seconds()
        if (now >= grabGlance.cooldownUntil) {
          const eyeX = furniture?.current ? 274 : 564
          const eyeY = furniture?.current === 'arrival' ? 99 : furniture?.current ? 235 : (264 + portrait.drop)
          const gx = Math.max(-0.85, Math.min(0.85, (asahiPress.helper.x - (furniture?.current ? 543 + (eyeX - 272) * (2240 / 810) : eyeX)) / 360))
          const gy = Math.max(-0.5, Math.min(0.75, (asahiPress.helper.y - (furniture?.current ? eyeY * (2240 / 810) : eyeY)) / 420))
          grabGlance = { gx, gy, until: now + 0.72, cooldownUntil: now + 4.0 }
        }
        host.startAsahiToss({
          slot: asahiPress.slot,
          tossId: tossedSlot.tossId,
          screenX: e.screenX,
          screenY: e.screenY,
          scale: Math.max(0.55, Math.min(1.6, startScale)),
          face: asahiPress.helper.face,
          returnX,
          returnY,
        })
      }
      if (asahiPress.dragging) {
        host.moveAsahiToss?.({ screenX: e.screenX, screenY: e.screenY })
      }
      locate()
      return
    }
    if (press && !(e.buttons & 1)) { release(false); return }
    if (press) {
      const dx = e.screenX - press.startX, dy = e.screenY - press.startY
      const step = e.screenX - press.lastX
      if (press.mode === 'tap' && Math.hypot(dx, dy) > 6) {
        // On the desktop a quick drag can start anywhere on Luna, including
        // the crown. The long-press timer still starts a deliberate rub.
        if (!host.dragMove && press.zone === 'head' && Math.abs(dy) < 18 && Math.abs(dx) > Math.abs(dy)) beginRub()
        else beginDrag()
      }
      if (press.mode === 'drag') {
        host.dragMove?.(step, e.screenY - press.lastY, { x: e.screenX, y: e.screenY })
        portrait.tug(step * W / Math.max(1, canvas.getBoundingClientRect().width))
      } else if (press.mode === 'rub' && Math.abs(step) > 1) {
        act('rub', Math.max(-1, Math.min(1, dx / 50)))
      }
      if (press.mode !== 'tap') { press.lastX = e.screenX; press.lastY = e.screenY }
      if (press.mode === 'drag') return
    }
    locate()
  }
  // Electron forwards mousemove even when this transparent window ignores clicks.
  window.addEventListener('mousemove', motion, event)
  function pointerDown(e: PointerEvent, helperOnly = false) {
    if (locked || e.button !== 0 || press || asahiPress) return
    if (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-interactive="true"]')) return
    point = { x: e.clientX, y: e.clientY }
    // Handle clicking or grabbing an active Asahi helper (works in both work & always-on modes).
    if (options.asahi && helpers && lastTeam?.visible && !pat) {
      const rect = canvas.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const px = (e.clientX - rect.left) * W / rect.width
        const py = (e.clientY - rect.top) * portrait.height / rect.height
        const hitHelper = hitAsahi(lastTeam, options.asahi.layout, px, py, () => {
          const zCheck = locate()
          return !!zCheck && zCheck.zone !== 'empty'
        })
        if (hitHelper) {
          const captureTarget = typeof canvas.parentElement?.setPointerCapture === 'function' ? canvas.parentElement : canvas
          if (e.isTrusted) captureTarget.setPointerCapture(e.pointerId)
          asahiPress = { id: e.pointerId, slot: hitHelper.slot, helper: hitHelper,
            startX: e.screenX, startY: e.screenY, dragging: false, target: captureTarget }
          locate()
          return
        }
      }
    }
    if (helperOnly) return
    const z = locate()
    if (!z || z.zone === 'empty') return
    const double = !!pending && bodyTarget(z.zone) && performance.now() - pending.at <= 320 &&
      Math.hypot(pending.x - e.screenX, pending.y - e.screenY) <= 14
    clearTap()
    const captureTarget = typeof canvas.parentElement?.setPointerCapture === 'function' ? canvas.parentElement : canvas
    if (e.isTrusted) captureTarget.setPointerCapture(e.pointerId)
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.screenX, startY: e.screenY,
      lastX: e.screenX, lastY: e.screenY, zone: z.zone, side: z.side, mode: 'tap', double, target: captureTarget }
    if (z.zone === 'head') rubTimer = window.setTimeout(beginRub, 265)
    locate()
  }
  canvas.addEventListener('pointerdown', pointerDown, event)
  window.addEventListener('pointerdown', e => {
    // Helper layers are click-through and can extend beyond the portrait.
    // Never turn a transparent margin or an overlaid control into a pet grab.
    if (e.target !== canvas && !e.defaultPrevented && lastTeam?.visible) pointerDown(e, true)
  }, event)
  window.addEventListener('pointerup', e => {
    if (e.button === 0 && asahiPress?.id === e.pointerId) {
      const old = asahiPress
      dropAsahiPress()
      if (old.dragging) {
        host.releaseAsahiToss?.()
      } else {
        const work = reading.snapshot()
        if (options.asahi?.pat && patFront && !deskWorking && work.phase === 'working' && work.mode === 'read' && work.holding) {
          daily?.interrupt()
          pat = new AsahiPat('manual', old.helper, portrait.drop, options.asahi.pat, 'manual')
          recent = performance.now()
        } else {
          asahi?.hopSpin(old.slot)
          if (deskWorking || furniture?.supportsTouch) brain.act('smile', 0)
        }
      }
      locate()
      return
    }
    if (e.button !== 0 || press?.id !== e.pointerId) return
    point = { x: e.clientX, y: e.clientY }
    // A quick flick can arrive as down/up only, without any intervening move.
    if (host.dragMove && press.mode === 'tap' && Math.hypot(e.screenX - press.startX, e.screenY - press.startY) > 6)
      beginDrag()
    if (press.mode === 'drag') {
      const dx = e.screenX - press.lastX, dy = e.screenY - press.lastY
      if (dx || dy) host.dragMove?.(dx, dy, { x: e.screenX, y: e.screenY })
    }
    release(true)
  }, event)
  function cancel() {
    if (asahiPress?.dragging) host.releaseAsahiToss?.()
    dropAsahiPress()
    point = undefined; daily?.interrupt(); release(false); locate()
  }
  window.addEventListener('pointercancel', cancel, event)
  const captureHost = typeof canvas.parentElement?.addEventListener === 'function' ? canvas.parentElement : canvas
  captureHost.addEventListener('lostpointercapture', e => {
    if (press?.id === e.pointerId || asahiPress?.id === e.pointerId) cancel()
  }, event)
  if (captureHost !== canvas) canvas.addEventListener('lostpointercapture', e => { if (press?.id === e.pointerId) cancel() }, event)
  window.addEventListener('blur', cancel, event)
  document.addEventListener('mouseleave', () => { point = undefined; locate() }, event)
  function releaseUnusedHands() {
    if (reading.borrowing && !reactions?.usesHands && !stretch?.active && !tea?.active && !companion?.holdingPage)
      return reading.releaseHands()
  }
  function cancelBorrow() {
    if (!reading.borrowing) return
    stretch?.interrupt()
    reactions?.stop()
    reading.releaseHands()
  }
  function stopExtras() {
    proactive?.interrupt()
    companion?.clear(true)
    scheduler.interrupt()
    tea?.interrupt()
    stretch?.interrupt()
    greeting?.interrupt()
    moments.interrupt()
    pat = undefined
    visitor = resting
    dropAsahiPress()
    cancelFlight(true)
    asahi?.reset()
    removeHelpers()
  }
  document.addEventListener('visibilitychange', () => {
    last = performance.now()
    scheduleFrame()
    if (!document.hidden) {
      // Consume any opportunity that elapsed while RAF was suspended.
      if (externalSince !== undefined) moments.step(0, { ...conditions(false), blocked: true })
      return
    }
    const interrupted = reading.interruptClose() || rest.closed || visitor.active || moments.raising || stretch?.active || tea?.active
    rest.interrupt()
    stopExtras()
    furniture?.hide()
    transition.clear()
    cancelBorrow()
    reactions?.stop(); fx?.fadeBursts(); cancel()
    // The hidden renderer may stop receiving frames. Restore the underlying
    // holding plate now, in the same turn as its foreground disappears.
    if (interrupted) draw(0)
  }, event)
  function menu(e: MouseEvent) {
    e.preventDefault()
    companion?.interrupt()
    tea?.interrupt()
    stretch?.interrupt()
    greeting?.interrupt()
    if (press) cancel()
    if (moments.raising) moments.interrupt()
    daily?.interrupt()
    reactions?.stopDaily(true,false)
    host.menu?.(e.clientX, e.clientY, e.shiftKey)
  }
  if (host.menu) canvas.addEventListener('contextmenu', menu, event)
  const furniture = options.loadFurniture && new FurnitureStage(canvas, options.loadFurniture, surface => {
    surface.addEventListener('pointerdown', pointerDown, event)
    if (host.menu) surface.addEventListener('contextmenu', menu, event)
  }, kind => options.onFurniture?.(kind))
  const offCancel = host.onDragCancel?.(() => { lastHit = undefined; cancel() })
  // A fullscreen app can prevent forwarded mousemove. Reuse the exact same
  // hit test without synthesizing a press or disturbing pointer capture.
  const offHover = host.onHoverPoint?.(next => {
    if (press || locked) return
    point = next ?? undefined
    locate()
  })
  const reactionBlocked = () => locked || !!press || !!pending || brain.reacting || (document.hidden && !preview)
  function conditions(quota: boolean, important = false) {
    const ui = host.daily?.()
    const state = reading.snapshot()
    const background = host.background?.()
    const team = options.asahiConfig?.()
    const watching = companion?.watching && reading.handsFree && parents.size > 0
    return {
      now: seconds(), since: externalSince, activity: brain.activity, hour: preview ? 14 : new Date().getHours(),
      raiseReady: portrait.raiseReady,
      helpers: helpers && team?.enabled && !team.hidden ? team.directingCount ?? team.count : 0,
      previewRaise: preview ? options.previewRaise?.() : undefined,
      idle: state.phase === 'idle' || !!(quota && watching),
      reading: state.mode === 'read' && state.holding && parents.size > 0 || !!(important && watching),
      blocked: !!(reactionBlocked() || reactions?.active || pat || greeting?.active || chats.size || ui?.waiting ||
        background?.doNotDisturb || background?.locked || team?.hidden ||
        (quota ? (ui?.quotaBlocked ?? ui?.blocked) : ui?.blocked || ui?.bubble && !ui.entertainment?.ownBubble)),
    }
  }
  function syncBackground() {
    const bg = host.background?.()
    const nextLocked = !!bg?.locked
    const nextQuiet = nextLocked || !!bg?.doNotDisturb
    if (nextQuiet === quiet && nextLocked === locked) return bg
    locked = nextLocked
    quiet = nextQuiet
    brain.setQuiet(quiet)
    if (quiet) {
      stopExtras()
      if (locked) {
        cancel()
        brain.interruptInteraction()
        reactions?.stop()
      } else reactions?.stopDaily(true, false)
      releaseUnusedHands()
      reading.quiet(locked)
    }
    // An approval or scheduled movement may have arrived without a frame.
    // Establish the new baseline before allowing another automatic cue.
    daily?.interrupt(!!host.daily?.().approval)
    if (externalSince !== undefined) moments.step(0, { ...conditions(false), blocked: true })
    return bg
  }
  function desktopOpening(acceptHover = false, reminder = false) {
    const bg = syncBackground()
    const c = conditions(false)
    if ((!c.idle && !(c.reading && reading.canPausePage) && !((reminder || companion?.watching) && reading.borrowing && freePage())) || host.daily?.().approvalPending ||
        c.blocked || bg?.timer || bg?.desktop || (moments.active && !(reminder && moments.optional)) || brain.napping || line ||
        (lastHover && !acceptHover)) return
    return c.now
  }
  const offReturn = host.onReturn?.(kind => {
    const now = desktopOpening()
    if (now === undefined || host.daily?.().returnDisabled || !greeting?.start(kind, now, brain.moodSnapshot(), rest.waking)) return false
    daily?.interrupt()
    recent = performance.now()
    return true
  })
  function desktopGesture(source: DesktopSource, id: ReactionId | null) {
    if (!daily || !reactions) return
    if (id === null) return reactions.stopDesktop(source)
    const now = desktopOpening()
    const ui = host.daily?.()
    if (now === undefined || ui?.focusing || (source === 'scene' ? ui?.sceneDisabled : ui?.mediaDisabled) ||
        !daily.desktop(id, now, brain.moodSnapshot())) return
    recent = performance.now()
    reactions.daily(id, source)
  }
  const offMedia = host.onMedia?.(listen => desktopGesture('media', listen ? performances.listen : null))
  const offScene = host.onScene?.(scene => desktopGesture('scene', scenePose(scene)))
  const offFocus = host.onFocus?.(gesture => {
    if (!gesture) return reactions?.setFocus(null)
    companion?.interrupt()
    // A right-click start can leave the pointer resting on the portrait.
    const now = desktopOpening(gesture.cue === 'start', true)
    if (!reactions || now === undefined || host.daily?.().focusDisabled ||
        !daily?.timer(now, brain.moodSnapshot())) return gesture.end(true)
    if (moments.optional) moments.interrupt()
    recent = performance.now()
    reactions.setFocus(gesture)
  })
  const offCue = host.onWorkCue?.(cue => {
    if (cue.kind !== 'quota' && !parents.has(cue.parentId)) return
    const important = cue.kind === 'quota' || cue.kind === 'tool_errors' || cue.kind === 'recovered'
    if (important) companion?.interrupt()
    if (cue.kind === 'quota') { reactions?.stopDesktop(); reactions?.setFocus(null) }
    moments.receive(cue, conditions(cue.kind === 'quota', important))
    if (moments.active) recent = performance.now()
  })
  // Local to this focused companion window. No system-wide registration.
  const offTask = host.onTask?.((id, event) => {
    syncBackground()
    recent = performance.now()
    const external = !id.startsWith('chat/')
    const tasks = external ? parents : chats
    if (tasks.has(id) === (event === 'work')) return
    const began = externalSince
    if (external) {
      if (event === 'work') {
        parents.add(id)
        if (host.onWorkCue) portrait.prepareRaise()
      }
      else {
        parents.delete(id)
        if (!parents.size) externalSince = undefined
        moments.end(id)
        scheduler.endParent(id)
        if (pat?.parentId === id) pat = undefined
      }
    } else {
      pat = undefined
      if (event === 'work') chats.add(id)
      else chats.delete(id)
    }
    // Parallel workers update the same live page, without restarting its action.
    if (event === 'work' && !(external && began !== undefined && reading.borrowing)) {
      companion?.interrupt()
      cancelBorrow()
      stretch?.interrupt()
      greeting?.interrupt()
      moments.interrupt()
      daily?.interrupt()
      reactions?.stop()
      if (external) externalSince ??= seconds()
    }
    // Only the last external result may use the closing grip. Never delay a
    // result for an image decode or replay it when the asset becomes ready.
    const folio = external && !!host.onWorkCue && (event === 'work'
      ? portrait.prepareClose()
      : !quiet && portrait.closeReady && !reactionBlocked())
    reading.task(id, event, folio)
    if (external && event === 'work' && companion?.watching && !quiet && !chats.size) reading.borrowHands(true)
    if (reading.snapshot().phase === 'ending') {
      companion?.interrupt()
      cancelBorrow()
    }
    if (locked || (quiet && external)) reading.quiet(locked)
    if (event !== 'work' && reading.snapshot().phase === 'ending') {
      greeting?.interrupt()
      reactions?.stopDesktop()
      reactions?.setFocus(null)
      // Wait for the actual end of the round, including the original review
      // and book-closing beat. Never celebrate a cancelled or failed chat.
      const now = seconds()
      const elapsed = now - (began ?? now)
      externalSince = undefined
      if (external && !quiet && daily && !reactionBlocked()) {
        if (event === 'error') daily.after('concern', now)
        if (event === 'done' && elapsed >= 60) daily.after(elapsed >= 2700 ? 'concern' : 'done', now)
      }
    }
  })
  // Consume at delivery, while the previous formation is still on screen.
  // An event arriving during a higher priority interaction is never queued.
  const offSubagent = host.onSubagent?.(signal => {
    const work = reading.snapshot()
    const cfg = options.asahiConfig?.()
    const ui = host.daily?.()
    const softBlocked = !!ui?.bubble || moments.active
    const hardBlocked = !!pat || reactionBlocked() || chats.size > 0 || !!reactions?.active ||
      !!greeting?.active || !!ui?.blocked || !!ui?.waiting || !!ui?.approvalPending
    const allowed = scheduler.reward(signal, {
      ...host.background?.(), now: seconds(), activeParents: parents,
      hidden: !!cfg?.hidden || (document.hidden && !preview),
      working: work.phase === 'working' && work.mode === 'read' && !work.demo,
      holding: work.holding, asahiEnabled: !!cfg?.enabled,
      helpersReady: !!(participant && helpers && patFront && options.asahi?.pat),
      interacting: hardBlocked || softBlocked,
      mood: brain.moodSnapshot(),
    })
    if (allowed && participant && options.asahi?.pat) {
      if (deskWorking || furniture?.current) {
        asahi?.hopSpin(participant.slot)
        lightExpr = { kind: 'proud', until: seconds() + 2.2 }
      } else {
        daily?.interrupt()
        pat = new AsahiPat(signal.parentId, participant, participantDrop, options.asahi.pat, 'complete')
        pendingReward = undefined
        recent = performance.now()
      }
    } else if (!hardBlocked && softBlocked && signal.live === true && signal.outcome === 'done' &&
        signal.workedSeconds >= 5 && parents.has(signal.parentId) && work.holding && cfg?.enabled) {
      pendingReward = { parentId: signal.parentId, until: seconds() + 2.5 }
    }
  }, seq => scheduler.baseline(seq))
  const offReaction = reactions && host.onReaction?.((id, mood, variant, source) => {
    // No chat handoff exists for an independent remark. Use the idle gesture
    // channel, yielding to a manual gesture, touch, tea or active page.
    if (source === 'remark') {
      const ui = host.daily?.()
      if (id !== null && ui && !ui.blocked && !ui.focusing && !ui.waiting && !ui.approvalPending &&
          !host.background?.().doNotDisturb && !reactionBlocked() && reading.snapshot().phase === 'idle' &&
          !chats.size && !pat && !brain.napping && !reactions.active && !moments.active &&
          !tea?.active && !stretch?.active && !companion?.scene && !greeting?.active && !furniture?.current) {
        reactions.daily(id, 'idle', variant)
        recent = performance.now()
      }
      return
    }
    companion?.interrupt()
    pat = undefined
    daily?.interrupt()
    if (reactions.manualActive) return
    if (id === null || reactionBlocked()) { reactions.stop(); return }
    recent = performance.now()
    reactions.start(id, mood, variant)
  }, mood => {
    companion?.interrupt()
    pat = undefined
    daily?.interrupt()
    if (!reactions.manualActive && !reactionBlocked()) reactions.quiet(mood)
  })
  if (host.setWorkState && !host.onTask) window.addEventListener('keydown', e => {
    if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const state = reading.snapshot()
    if (state.phase !== 'working' || state.demo) return
    const outcome = e.key === '1' ? 'done' : e.key === '2' ? 'cancel' : e.key === '3' ? 'error' : null
    if (!outcome) return
    e.preventDefault()
    recent = performance.now()
    reading.task('', outcome)
  }, event)
  let manualBlinkUntil = 0
  let lightExpr: { kind: 'proud' | 'puzzled'; until: number } | undefined
  function handleAction(id: string) {
    if (id === 'light:proud' || id === 'light:puzzled') {
      if (!locked && !document.hidden) {
        lightExpr = { kind: id === 'light:proud' ? 'proud' : 'puzzled', until: seconds() + 2.4 }
      }
      return
    }
    if (id === 'blink') manualBlinkUntil = seconds() + .35
    if (id.startsWith('life:')) {
      if (options.furniture?.() && !locked && !press && reading.snapshot().phase === 'idle') {
        proactive?.interrupt(true)
        furniture?.clock.manual(id, seconds())
      }
      return
    }
    if ((id === 'tea' && tea?.active) || (id === 'stretch' && stretch?.active)) return
    proactive?.interrupt(true)
    companion?.interrupt()
    if (id === 'tea') {
      if (tea && !locked && !press && (reading.snapshot().phase === 'idle' || freePage()) && !brain.napping) {
        clearTap()
        brain.interruptInteraction()
        if (reactions?.active) reactions.stop()
        stretch?.interrupt()
        moments.interrupt()
        greeting?.interrupt()
        daily?.interrupt()
        tea.request()
      }
      return
    }
    if (tea?.active) tea.interrupt()
    if (id === 'stretch') {
      if (host.daily && !locked && !press && (reading.snapshot().phase === 'idle' || freePage()) && !brain.napping) {
        clearTap()
        brain.interruptInteraction()
        reactions?.stop()
        moments.interrupt()
        greeting?.interrupt()
        daily?.interrupt()
        stretch ??= new ShoulderStretch(scheduler)
        stretch.request(seconds())
      }
      return
    }
    stretch?.interrupt()
    greeting?.interrupt()
    if (locked && (gestures.has(id) || id.startsWith('reaction:'))) return
    if (gestures.has(id) || id === 'reset' || id === 'chat' || id.startsWith('reaction:'))
      reading.interruptClose()
    if (moments.raising && (gestures.has(id) || id === 'reset' || id === 'chat' ||
        id.startsWith('framing') || id.startsWith('reaction:'))) moments.interrupt()
    if (gestures.has(id) || id === 'reset' || id === 'chat' || id.startsWith('reaction:')) pat = undefined
    if (id.startsWith('reaction:')) {
      const choice = id.slice('reaction:'.length)
      if (!reactions || !validChoice(choice) || choice === 'none' ||
          press || document.hidden) return
      daily?.interrupt()
      clearTap()
      brain.interruptInteraction()
      recent = performance.now()
      reactions.manual(performances[choice])
      return
    }
    daily?.interrupt()
    reactions?.stopDaily(true,false)
    if (levels.has(id)) brain.activity = id as Activity
    if (id === 'toggleSpeech') speech = !speech
    if (id === 'reset' || gestures.has(id)) reactions?.stop()
    if (id === 'reset') {
      // Resetting the portrait must not cancel a reading session.
      lastHit = undefined; cancel(); brain.reset(); portrait.reset()
    }
    if (!host.onTask && (id === 'demo' || id === 'work' || id === 'done' || id === 'cancel' || id === 'error')) {
      clearTap()
      recent = performance.now()
      if (id === 'demo') reading.demo()
      else reading.task('', id)
    }
    if (gestures.has(id) && !press) {
      clearTap()
      const ui = host.daily?.()
      const company = ui?.companionship
      if (id === 'talk' || !proactive || !ui || !company) act(id, 1)
      else {
        recent = performance.now()
        brain.interruptInteraction()
        brain.act(id, 1, () => speech && options.allowLines?.() !== false && !quiet && !document.hidden &&
          !ui.bubble && !ui.focusing && !ui.waiting && !ui.blocked && !ui.approvalPending &&
          !chats.size && (reading.snapshot().phase === 'idle' || freePage()) && proactive.claimLightLine(seconds(), company))
      }
    }
    options.action?.(id)
  }
  const offAction = host.onAction?.(handleAction)

  function draw(dt: number) {
    if (preview) previewTime += dt
    const now = seconds()
    const activity = options.activity?.()
    if (activity && levels.has(activity)) brain.activity = activity
    const title = options.userTitle?.()
    if (title !== undefined) brain.userTitle = title || '你'
    const context = host.daily?.()
    const entertainment = context?.entertainment
    const company = context?.companionship
    const setting = options.furniture?.()
    const fixed = setting?.enabled && setting.mode !== 'free'
    brain.tone = company?.tone ?? 'balanced-warm'
    const localBubble = entertainment?.ownBubble || company?.ownBubble
    if (!entertainment && companion?.configured) {
      companion.clear()
      portrait.setMusic()
    }
    const background = syncBackground()
    const desktop = greeting?.active || background?.desktop
    const timer = reactions?.focusActive || background?.timer
    const config = asahi && options.asahiConfig?.()
    const hidden = document.hidden && !options.selfTest
    const enabled = !!config?.enabled
    const count = config?.count ?? 0
    if (context?.waiting || context?.approvalPending || hidden || locked || chats.size) {
      companion?.interrupt()
      cancelBorrow()
    }
    releaseUnusedHands()
    const before = reading.snapshot()
    // Changing only the legs leaves the same torso, hand anchors and
    // reading clock in place. A new framing or standing up still yields.
    const lower = portrait.lowerPlate
    const changedPlate = previousPlate !== lower
    const changingPose = changedPlate && !(previousPlate?.drop &&
      previousPlate.drop === lower?.drop && previousPlate.cutY === lower.cutY)
    const sharingPage = freePage()
    const owner = behaviorOwner({ ...background, desktop, timer, hidden, sharingPage, working: before.phase !== 'idle',
      interacting: !!context?.blocked || !!press || !!pending || changingPose || chats.size > 0 })
    const lifeAction = stretch?.active || tea?.active
    const attentive = owner === 'idle' && !reactionBlocked() && !reactions?.active && !context?.waiting && !lifeAction
    if (context?.focusing || reactions?.focusActive || lifeAction || companion?.scene || company?.ownBubble ||
        company?.life?.action === 'read' || fixed) brain.deferRest(dt)
    const base = brain.step(dt, attentive, speech && options.allowLines?.() !== false)
    const original = !!preview && !!options.previewStill?.()
    if (original) {
      if (portrait.drop && portrait.software) base.balance = 0
    } else {
      // A small shoulder drift rides the existing, irregular breath. Keep
      // the supporting foot planted throughout.
      const softness = brain.activity === 'quiet' ? .45 : 1
      const drift = .105 * softness * base.breath * (press ? .18 : 1)
      base.balance = (base.balance ?? 0) * (portrait.drop ? 1.20 : 1.12) + drift
    }
    const blocked = reactionBlocked()
    previousPlate = lower
    if (daily && context && reactions) {
      const userBusy = owner !== 'idle' && owner !== 'work'
      const approval = !!context.approval
      if (reactions.focusActive) {
        if (owner !== 'timer' || context.focusDisabled || context.waiting || (context.bubble && !context.focusBubble) ||
            context.approvalPending || config?.hidden || base.speech || brain.napping) reactions.setFocus(null)
      } else reactions.stopDaily(userBusy, approval)
      if (context.focusing || context.waiting || context.bubble || lastHover || config?.hidden ||
          base.speech || brain.napping || context.approvalPending || (before.phase !== 'idle' && !sharingPage)) reactions.stopDesktop()
      if (context.mediaDisabled) reactions.stopDesktop('media')
      if (context.sceneDisabled) reactions.stopDesktop('scene')
      const cue = daily.step({
        now, activity: brain.activity, seated: !!portrait.drop, focusing: context.focusing || !!(proactive && company),
        blocked: userBusy || reactions.active || moments.active || !!pat || !!lifeAction || !!companion?.active,
        hovering: lastHover,
        canBorrow: sharingPage && !brain.napping,
        reacting: brain.reacting, speaking: !!base.speech || context.bubble,
        waiting: approval, phase: before.phase, holding: before.holding,
        nightWindow: context.nightWindow,
      })
      if (cue) { recent = performance.now(); reactions.daily(cue.id, cue.reason, cue.variant) }
    }
    const listening = reactions?.withBook(dt,blocked)
    const prevPatMode = pat?.mode
    if (pat && (!enabled || config?.hidden || blocked || !!listening || reactions?.active ||
        context?.waiting || context?.blocked || context?.bubble || chats.size ||
        deskWorking || !!furniture?.current ||
        before.phase !== 'working' || !before.holding || owner === 'quiet' ||
        (pat.mode === 'complete' && !parents.has(pat.parentId)))) {
      pat = undefined
    }
    const syllable = preview && options.previewSpeech ? options.previewSpeech()
      : base.speech ? base.mouth / .248 : 0
    const beat = pat?.step(dt, syllable, original) ?? resting
    if (beat.active) {
      visitor = beat
    } else if (visitor.active && prevPatMode && prevPatMode !== 'complete' && visitor.reserved !== undefined) {
      // Seamless handoff for manual / encourage / welcome pat: resume cruise from exact last pat position!
      asahi?.handoffFromPat(visitor.reserved, visitor.x + visitor.width / 2, visitor.y + visitor.height / 2, visitor.angle, 'happy')
      visitor = resting
    } else if (visitor.active && enabled && !hidden && !config?.hidden && owner !== 'quiet') {
      const prevSlot = visitor.reserved
      visitor = withdrawPat(visitor, dt)
      if (!visitor.active && prevSlot !== undefined) asahi?.clearSlot(prevSlot)
    } else {
      if (visitor.active && visitor.reserved !== undefined) asahi?.clearSlot(visitor.reserved)
      visitor = resting
    }
    if (!beat.active) pat = undefined
    // Waiting pauses the same reading and pen clocks without dispatching an
    // approval or touching the main task. Resume at precisely the old word.
    const moment = host.onWorkCue && (externalSince !== undefined || moments.active)
      ? moments.step(dt, changingPose ? { ...conditions(moments.quota), blocked: true }
        : conditions(moments.quota, moments.active && !moments.optional)) : undefined
    if (companion && entertainment && context && reactions) {
      companion.step(now, entertainment, {
        blocked: !!(hidden || locked || quiet || config?.hidden),
        busy: !!(blocked || changingPose || lifeAction || moment || visitor.active || desktop || timer ||
          context.waiting || context.approvalPending || context.blocked || context.focusing ||
          context.bubble && !entertainment.ownBubble || base.speech || brain.napping ||
          reactions.active && !reactions.entertaining || before.phase !== 'idle' && !sharingPage),
        canBorrow: sharingPage, seated: !!portrait.drop, mood: brain.moodSnapshot(),
        sceneChance: company?.preferences.sceneChance,
      })
    }
    if (owner === 'quiet' || blocked || context?.blocked || config?.hidden || reactions?.active)
      reading.interruptClose()
    const pausePen = !!(context?.waiting || beat.active || moment || greeting?.active || reactions?.focusActive)
    const reacting = brain.reacting || !!listening || (brain.napping && before.holding)
    let p = reading.step(dt, listening ?? base, reacting, pausePen, reactions?.loadingGesture)
    if (moment) poseForWork(p, moment)
    if (options.selfTest && options.asahi?.pat) canvas.dataset.pat = JSON.stringify(beat)
    reactions?.expression(dt, blocked, p)
    if (entertainment) companion?.prepare(portrait, p, now)
    const hadGesture = reactions?.usesHands
    const gesture = reactions?.gesture(dt,blocked,p.blink,company?.speech)
    // A finished gesture has just uncovered the portrait. Sample the
    // restored book on this frame, without ticking the page a second time.
    if (hadGesture && !gesture && releaseUnusedHands()) p = reading.step(0, base, reacting, pausePen)
    reactions?.settle(p, dt, blocked || !!moment || quiet || !!tea?.active || !!stretch?.active)
    p.state = gesture ?? listening?.state ?? p.state
    let work = reading.snapshot()
    const working = work.phase === 'working'
    const mood = brain.moodSnapshot()
    const gate = scheduler.step({
      ...background, desktop, timer, sharingPage, now, mood, working, holding: work.holding, helpersReady: !!helpers, hidden,
      interacting: beat.active || !!moment || blocked || owner === 'interaction' || !!context?.waiting ||
        (!!context?.bubble && !localBubble && !(greeting?.active && context.returnBubble) && !(reactions?.focusActive && context.focusBubble)) ||
        !!base.speech || (!!reactions?.active && !reactions.focusActive) || !!listening,
      asahiCount: count, asahiEnabled: enabled && !config?.hidden,
    })
    rest.apply(p, now, background?.restMode, !locked && !hidden && !config?.hidden && !changedPlate &&
      !blocked && !lastHover && !context?.blocked && !context?.waiting && !context?.approvalPending &&
      (!context?.bubble || !!(greeting?.active && context.returnBubble)) && !chats.size && !parents.size &&
      !reactions?.active && !moments.active && !lifeAction && !beat.active && !visitor.active &&
      !brain.napping && !p.speech && work.phase === 'idle' && p.state === '静静相伴')
    if (greeting?.active) {
      if (owner !== 'desktop' || gate.owner !== 'desktop' || lastHover || context?.returnDisabled || config?.hidden)
        greeting.interrupt()
      else greeting.apply(p, now)
    }
    let team: ReturnType<AsahiTeam['step']> | undefined
    const vp = asahiViewport(context?.bubble)
    const rawMode = config?.mode ?? (enabled ? 'smart' : 'off')
    const smartMode = rawMode === 'off' || !enabled ? 'off' : 'smart'
    if (smartMode === 'off' && (tossedSlot || asahiPress)) {
      dropAsahiPress()
      cancelFlight(true)
    }
    const quietNow = gate.owner === 'quiet'
    const protectedSlots = asahi?.getProtectedSlots() ?? new Set<number>()
    if (pat && pat.mode !== 'complete' && visitor.reserved !== undefined) protectedSlots.add(visitor.reserved)
    if (asahiPress) protectedSlots.add(asahiPress.slot)
    if (tossedSlot) protectedSlots.add(tossedSlot.slot)
    const realWorkCount = working && (work.holding || deskWorking || reading.borrowing || asahi?.active) ? count : 0
    const actionNudge = !!(furniture?.current || tea?.active || stretch?.active)
    const smartOut = smartVisit.step({
      dt,
      mode: smartMode,
      realWorkCount,
      blocked: !!(config?.hidden || quietNow || hidden || locked),
      actionNudge,
      protectedSlots,
    })
    const effectiveCount = rawMode === 'always'
      ? Math.max(config?.alwaysCount ?? 1, realWorkCount)
      : smartOut.targetCount
    const wantsHelpers = smartMode !== 'off' && (effectiveCount > 0 || protectedSlots.size > 0)
    const furniturePerch = furniture?.current === 'write' ? 'write'
      : furniture?.current === 'chair' ? 'chair'
        : !furniture?.current && portrait.drop > 0 && context?.companionship?.posture === 'sit' ? 'seated'
          : undefined
    if (asahi && (asahi.active || wantsHelpers || options.selfTest || beat.active || helperLayer)) {
      if (wantsHelpers && !config?.hidden && !quietNow) requestHelpers()
      team = asahi.step(dt, {
        count: effectiveCount, enabled: smartMode !== 'off', mode: smartMode,
        showTag: smartOut.isWork && smartOut.showTag,
        furniture: furniturePerch,
        raising: moments.raising, moving: !!config?.hidden, hidden: quietNow,
        working: effectiveCount > 0 && !!helpers,
        drop: portrait.drop, allowGlance: gate.allowGlance, asahiGlance: gate.asahiGlance,
        reserved: visitor.reserved, protectedSlots,
        bounds: vp.bounds,
      }, p)
      // Dynamically update toss return target if Luna moved or changed posture mid-toss.
      if (tossedSlot && host.updateAsahiTossTarget) {
        const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null
        if (rect && rect.width > 0 && rect.height > 0) {
          const anchor = options.asahi?.layout.tileCentersInFrame[tossedSlot.slot] ?? [330, 255]
          const [uw, uh] = options.asahi?.layout.upperBodyCanvas ?? [1086, 1448]
          const [fw, fh] = options.asahi?.layout.referenceFrame ?? [403, 520]
          const ratio = uh / fh
          const ax = uw / 2 + (anchor[0] - fw / 2) * ratio
          const ay = anchor[1] * ratio + portrait.drop
          const rx = Math.round(window.screenX + rect.left + (ax / W) * rect.width)
          const ry = Math.round(window.screenY + rect.top + (ay / portrait.height) * rect.height)
          if (Math.abs(rx - tossedSlot.lastX) >= 2 || Math.abs(ry - tossedSlot.lastY) >= 2) {
            tossedSlot.lastX = rx
            tossedSlot.lastY = ry
            host.updateAsahiTossTarget({ returnX: rx, returnY: ry })
          }
        }
      }
      if (team.visible && count > 0 && work.holding) teamActiveSince ??= now
      else teamActiveSince = undefined
      if (!pat && participant && helpers && patFront && options.asahi?.pat && !deskWorking && !furniture?.current &&
          work.phase === 'working' && work.mode === 'read' && !work.demo && work.holding) {
        if (pendingReward) {
          if (now > pendingReward.until || !parents.has(pendingReward.parentId)) pendingReward = undefined
          else if (!moments.active && !reactionBlocked() && !chats.size && !reactions?.active && !greeting?.active &&
              !context?.blocked && !context?.waiting && !context?.approvalPending && !context?.bubble &&
              scheduler.claimPendingReward(pendingReward.parentId, {
                ...host.background?.(), now, activeParents: parents,
                hidden: !!config?.hidden || (document.hidden && !preview),
                working: true, holding: work.holding, asahiEnabled: enabled,
                helpersReady: true, interacting: false, mood,
              })) {
            pat = new AsahiPat(pendingReward.parentId, participant, participantDrop, options.asahi.pat, 'complete')
            pendingReward = undefined
            recent = performance.now()
          }
        } else if (teamActiveSince !== undefined && now - teamActiveSince >= 45 &&
            scheduler.encourage({
              ...host.background?.(), now, activeParents: parents,
              hidden: !!config?.hidden || (document.hidden && !preview),
              working: true, holding: work.holding, asahiEnabled: enabled,
              helpersReady: true, asahiCount: count, teamAge: now - teamActiveSince,
              interacting: !!pat || moments.active || reactionBlocked() || chats.size > 0 || !!reactions?.active ||
                !!greeting?.active || !!context?.blocked || !!context?.waiting || !!context?.approvalPending || !!context?.bubble,
              mood,
            })) {
          pat = new AsahiPat('encourage', participant, participantDrop, options.asahi.pat, 'encourage')
          recent = performance.now()
        }
      }
      const tug = poseForPat(p, beat, original, dt)
      if (tug) portrait.tug(tug)
      // On an interruption give control of the hand and expression back at
      // once, but let the torso settle over the guest's brief departure.
      if (beat.active) lastPatBalance = p.balance ?? 0
      else if (visitor.active && !original) {
        const k = visitor.alpha
        p.balance = lastPatBalance * k + (p.balance ?? 0) * (1 - k)
      }
    }
    const handsAvailable = work.phase === 'idle' || freePage()
    const key = work.phase + '/' + work.demo + '/' + handsAvailable
    if (key !== notified) {
      notified = key
      host.setWorkState?.(work.phase, work.demo, handsAvailable)
    }
    if (line !== p.speech) { line = p.speech; options.line(line) }
    if (changedPlate && !options.selfTest && !hidden && !locked) {
      transition.capture(canvas, 'minor')
    }
    const inFurniture = !!(furniture?.current || fixed || company?.life)
    const inEntertainment = !!companion?.inScene
    if (context?.autoStretch) stretch ??= new ShoulderStretch(scheduler)
    let teaState: string | undefined
    if (stretch || tea) {
      const paused = hidden || quiet || !!context?.focusing ||
        !!context?.blocked || !!config?.hidden || blocked || chats.size > 0 || !!context?.waiting || !!context?.approvalPending ||
        inFurniture
      const occupied = !!(context?.bubble && !localBubble || line || beat.active || visitor.active ||
        moments.active || reactions?.active || greeting?.active || companion?.active)
      const page = gate.owner === 'work' && freePage()
      const available = page || (gate.owner === 'idle' && work.phase === 'idle')
      const unavailable = paused || occupied || changedPlate || !available || brain.napping ||
        (!page && (p.holding || p.state !== '静静相伴'))
      if (stretch) {
        stretch.step(p, now, !!context?.autoStretch && !inFurniture && !inEntertainment, unavailable || !!tea?.active, lastHover, mood,
          page ? freeHands : undefined, context?.stretchSeconds, company?.speech)
        if (!context?.autoStretch && !stretch.active) stretch = undefined
      }
      teaState = tea?.step(now, {
        enabled: !!context?.autoTea && !inFurniture && !inEntertainment, interval: context?.teaSeconds, rest: context?.teaRest, hovering: lastHover, mood, blink: p.blink,
        speech: company?.speech,
        busy: unavailable || !!stretch?.active,
        // The saucer, like a gesture, replaces both hands at the closed eyelids.
        freeHands: page ? () => reading.borrowHands() && !work.holding : undefined,
      })
      if (teaState) p.state = teaState
      else if (lifeAction && releaseUnusedHands()) {
        p = reading.step(0, base, reacting, pausePen)
        work = reading.snapshot()
      }
    }
    if (entertainment) companion?.watch(p, now, entertainment, !!portrait.drop,
      !!(gesture || teaState || tea?.active || stretch?.active || reactions?.active || pat || moment || blocked))
    if (company && proactive && context) {
      const cue = reactions?.activeCue
      // The five tea poses share one event, beginning only when the tea
      // stage has actually drawn the cup. Loading alone never earns a line.
      const event = teaState ? 'tea' : companionshipEvent(p.state,
        cue?.source === 'idle' || cue?.source === 'manual' ? cue.id : undefined)
      const manual = event === 'tea' ? tea?.manualActive : event === 'stretch' ? stretch?.manualActive : cue?.source === 'manual'
      // The notebook is still working while the visible gesture borrows
      // Luna's hands. Only the selected gesture may speak during this loan.
      const speakingOnPage = manual && freePage()
      proactive.step(now, company, {
        blocked: !!(hidden || quiet || config?.hidden || context.focusing || context.blocked || context.waiting ||
          context.approvalPending || blocked || line || (work.phase !== 'idle' && !speakingOnPage) ||
          companion?.scene && !manual ||
          desktop || timer || moment || visitor.active || chats.size || context.bubble && !company.ownBubble),
        occupied: !!(fixed || reactions?.active || tea?.active || stretch?.active || brain.napping || lastHover ||
          p.state !== '静静相伴' || mood.lastTouchAge < 3 || mood.phase !== 'calm' && mood.phase !== 'warm'),
        event, manual, tea: !!tea,
      })
      proactive.apply(p, now)
    }
    reading.gestureDrawn(!!gesture || !!teaState)
    releaseUnusedHands()
    if (options.seat) {
      const seat = portrait.drop ? options.seat() : undefined
      const resting = !original && !fixed && !quiet && !hidden && !locked && !blocked &&
        !context?.blocked && !context?.focusing && !context?.waiting && !context?.approvalPending &&
        !gesture && !teaState && !visitor.active && !companion?.scene && !reactions?.active &&
        !company?.life && !moment && !stretch?.active && !chats.size && work.phase === 'idle' &&
        !p.speech && p.state === '静静相伴'
      const balance = seatedBalance.step(dt, seat, resting, p.balance ?? 0,
        portrait.software, portrait.upperMotion.pivot, portrait.height)
      if (seat && !original) p.balance = balance
    }
    // A usage check borrows only the face. Leave the page, hands and the
    // existing action clock alone, just as the seated response does.
    if (hidden || locked || quiet || config?.hidden || chats.size || context?.waiting ||
        context?.approvalPending || (lightExpr && now >= lightExpr.until)) lightExpr = undefined
    const activeLight = lightExpr?.kind
    const feedback = !original && !gesture && !teaState && !beat.active && !reactions?.active && activeLight
    if (feedback) {
      if (feedback === 'proud') p.smile = Math.max(p.smile, .48)
      else { p.tilt = Math.max(p.tilt, .16); p.brow = -.35 }
      if (canvas.dataset.light !== feedback) canvas.dataset.light = feedback
    } else if (canvas.dataset.light) delete canvas.dataset.light
    if (!gesture && !teaState) portrait.draw(p, dt, false, beat.arm, beat.stroke)
    if (entertainment) companion?.afterDraw(now, entertainment)
    if (reactions?.focusActive) reactions.afterDraw()
    // Wait for this frame's shoulder and forearm before placing the visitor.
    if (team) paintHelpers(team, visitor, vp)
    const effects = (fx || beat.active) ? options.effectsConfig?.() : undefined
    const patLine = beat.active && !original && helperLayer && effects?.reactionEffects !== false
      ? (() => {
          helperLayer.save()
          helperLayer.translate(helperOffset.x, helperOffset.y)
          const r = paintPatLines(helperLayer, beat, portrait.drop)
          helperLayer.restore()
          return r
        })() : undefined
    if (options.selfTest) {
      if (patLine) canvas.dataset.patLine = patLine
      else delete canvas.dataset.patLine
    }
    const note = companion?.note(now)
    if (fx) {
      const cfg = quiet ? { reactionEffects: false, sakuraPetals: !locked && !!effects?.sakuraPetals,
        softShimmer: !locked && !!effects?.softShimmer }
        : effects ?? { reactionEffects: true, sakuraPetals: false, softShimmer: false }
      const cfgKey = (cfg.reactionEffects ? 'r' : '') + (cfg.sakuraPetals ? 'p' : '') + (cfg.softShimmer ? 's' : '')
      if (cfgKey !== fxLastCfg) {
        const hadAmbient = fx.hasAmbient
        fxLastCfg = cfgKey
        fx.setConfig(cfg)
        if (!hadAmbient && fx.hasAmbient) {
          fx.prime(portrait.height, portrait.drop, work.holding ? 'working' : 'calm', reactions?.activeId, work.holding)
        }
      }
      const activeCue = reactions?.activeCue
      // Scenes and timer reminders borrow the gesture without linked bursts.
      if (activeCue && activeCue.source !== 'scene' && activeCue.source !== 'focus' && activeCue.source !== 'entertainment') {
        const tok = `${activeCue.id}:${activeCue.variant ?? ''}:${activeCue.token}`
        if (tok !== fxLastReactionToken) {
          fxLastReactionToken = tok
          const fxCue = mapReactionCue(activeCue.id, activeCue.variant)
          if (fxCue) triggerFx(fxCue, tok)
        }
      } else {
        fxLastReactionToken = ''
      }
      const activeExpr = brain.activeExpression
      if (activeExpr) {
        const exprTok = `${activeExpr.id}:${activeExpr.token}`
        if (exprTok !== fxLastExprToken) {
          fxLastExprToken = exprTok
          if (activeExpr.id === 'tsundere_avert') triggerFx('tsundere_glance', exprTok)
        }
      } else {
        fxLastExprToken = ''
      }
      const pages = cfg.reactionEffects && (moment?.kind === 'compact' || moment?.kind === 'phase')
      const sigh = cfg.reactionEffects && p.exhale
      if (!fx.hasActiveWork && !pages && !sigh && note === undefined) {
        if (fxCanvas?.isConnected) {
          fxCtx?.clearRect(0, 0, W, fxCanvas.height)
          fxCanvas.remove()
        }
        if (cfgKey) canvas.dataset.effects = cfgKey
        else delete canvas.dataset.effects
      } else {
        canvas.dataset.effects = cfgKey
        if (fx.hasActiveWork) ensureFxSprites()
        const ctx = ensureFxCanvas()
        const fxMood: EffectMood = brain.moodSnapshot().phase === 'sulking' ? 'sulking'
          : work.holding ? 'working' : 'calm'
        fx.step(dt, portrait.height, portrait.drop, fxMood, reactions?.activeId, work.holding)
        fx.draw(ctx, fxSprites, portrait.height, portrait.drop, reactions?.activeId, work.holding)
        if (pages) gatherPages(ctx, moment.elapsed, portrait.drop)
        if (sigh) {
          const {weight, pivot} = portrait.upperMotion
          ctx.save()
          ctx.translate(weight * (pivot - 343), portrait.drop + (portrait.software ? 0 : p.nod * 7.6 - p.breath * 1.35))
          drawBreath(ctx, sigh)
          ctx.restore()
        }
      }
    } else if (note === undefined && fxCanvas?.isConnected) fxCanvas.remove()
    if (note !== undefined) {
      const ctx = fx ? fxCtx! : ensureFxCanvas()
      if (!fx) ctx.clearRect(0, 0, W, portrait.height)
      ctx.save()
      ctx.translate(0, portrait.drop)
      paintNotes(ctx, note)
      ctx.restore()
    }
    if (probe && frames < 400) canvas.dataset.draws = String(++frames)
    const furnitureInteractive = !!furniture?.supportsTouch
    const activeGrabGlance = now < grabGlance.until
    const response: SeatResponse | undefined = furnitureInteractive && (brain.reacting || !!p.speech || now < manualBlinkUntil || !!activeLight || activeGrabGlance)
      ? {
          blink: base.blink, nod: base.nod, tilt: activeLight === 'puzzled' ? Math.max(base.tilt, 0.16) : base.tilt,
          smile: activeLight === 'proud' ? Math.max(base.smile, 0.48) : base.smile,
          blush: base.blush,
          gazeX: activeGrabGlance ? grabGlance.gx : base.gazeX,
          gazeY: activeGrabGlance ? grabGlance.gy : base.gazeY,
          brow: activeLight === 'puzzled' ? -0.35 : base.brow,
          mouth: base.mouth, drowsiness: base.drowsiness, lidArt: base.lidArt,
        }
      : now < manualBlinkUntil || fixed && setting.mode === 'tea'
        ? { blink: base.blink, tilt: 0, nod: 0, smile: 0 } : undefined
    const prevFurniture = furniture?.current
    const canDeskWork = !!(furniture && setting?.enabled && portrait.drop && !hidden && !locked && !quiet && !config?.hidden)
    if (work.phase === 'working') {
      if (!deskWorking && canDeskWork && (prevFurniture === 'write' ||
          (setting?.mode === 'free' && prevFurniture && ['read', 'chair', 'near', 'gentle', 'tea'].includes(prevFurniture)))) {
        deskWorking = true
      }
      if (!canDeskWork) deskWorking = false
    } else if (work.phase === 'idle') {
      deskWorking = false
    }
    furniture?.clock.workDesk(deskWorking && work.phase !== 'idle')
    const deskEnding = deskWorking && work.phase === 'ending'
    const deskResponse: SeatResponse | undefined = deskEnding
      ? { blink: base.blink, nod: base.nod * 0.5, tilt: base.tilt * 0.5, smile: Math.max(base.smile, 0.55) }
      : response
    furniture?.draw(setting && { settings: setting, cue: company?.life, response: deskResponse, teaSeconds: context?.teaSeconds }, now, dt,
      !!(hidden || locked || quiet || config?.hidden || context?.focusing || context?.waiting ||
        context?.approvalPending || chats.size || (work.phase !== 'idle' && !deskWorking) || desktop || timer ||
        companion?.inScene || visitor.active || moment || gesture || reactions?.active || teaState || tea?.active ||
        stretch?.active || brain.napping || ((p.speech || brain.reacting) && !furnitureInteractive)))
    const nextFurniture = furniture?.current
    if (nextFurniture !== prevFurniture && !options.selfTest && !hidden && !locked) {
      transition.capture(canvas, 'major')
      triggerFx('scene_transition', 'scene:' + Math.floor(performance.now() / 300))
    }
    lastFurnitureKind = nextFurniture
    if (transition.running && (hidden || locked)) transition.clear()
    if (transition.running) {
      transition.step(dt)
      transition.draw()
    }
    if (canvas.dataset.pose !== p.state) canvas.dataset.pose = p.state
    if (options.selfTest) {
      if (options.previewRaise) canvas.dataset.raisedPen = JSON.stringify(p.raisedPen ?? null)
      canvas.dataset.sample = JSON.stringify({ ...p, activity: brain.activity, speechEnabled: speech })
      canvas.dataset.work = JSON.stringify(work)
    }
    locate()
  }
  // Only a host with a wake subscription may stop polling altogether.
  // Offline preview clocks and the hidden test interval remain host-owned.
  function scheduleFrame() {
    if (options.selfTest || controller.signal.aborted) return
    if (document.hidden || (locked && host.onQuietChange)) {
      if (raf !== undefined) cancelAnimationFrame(raf)
      raf = undefined
    } else if (raf === undefined) raf = requestAnimationFrame(frame)
  }
  function frame(now: number) {
    if (!options.selfTest) raf = undefined
    const dt = now - last
    const active = !!press || !!line || !!fx?.hasActiveWork || !!asahi?.active || moments.raising || transition.running || now - recent < 3800
    if ((document.hidden && !options.selfTest) || (locked && host.onQuietChange)) last = now
    else if (dt >= (active ? 15 : 32)) {
      draw(Math.min(dt, 90) / 1000)
      last = now
    }
    // On Windows a never-shown BrowserWindow can throttle RAF to 1 Hz.
    // Drive the same clock from elapsed real time for the hidden test only.
    scheduleFrame()
  }
  // A system lock can suspend frames immediately. Clear the visible overlays
  // on the event itself, and reconcile the latest task before waking up.
  const offQuiet = host.onQuietChange?.(() => {
    last = performance.now()
    draw(1 / 120)
    scheduleFrame()
  })
  draw(0)
  if (preview) preview(dt => {
    if (!controller.signal.aborted && Number.isFinite(dt) && dt >= 0) draw(dt)
  })
  else if (options.selfTest) raf = window.setInterval(() => frame(performance.now()), 16)
  else scheduleFrame()
  return () => {
    controller.abort()
    dropAsahiPress()
    cancelFlight(true)
    transition.dispose()
    furniture?.dispose()
    proactive?.interrupt()
    companion?.clear()
    removeHelpers()
    reactions?.dispose()
    if (fxCanvas) {
      fxCanvas.remove()
      fxCanvas.width = fxCanvas.height = 1
    }
    if (options.selfTest) clearInterval(raf)
    else if (raf !== undefined) cancelAnimationFrame(raf)
    offQuiet?.(); offReturn?.(); offMedia?.(); offScene?.(); offFocus?.(); offTossCancel?.()
    offAction?.(); offCancel?.(); offHover?.(); offTask?.(); offSubagent?.(); offCue?.(); offReaction?.(); offAsahiTossDone?.()
    cancel()
    portrait.dispose()
  }
}
