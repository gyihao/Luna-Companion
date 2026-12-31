// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'
import type { TaskEvent } from './notebook'

type Outcome = Exclude<TaskEvent, 'work'>
export const stowAt = 1.56
export const closeSpan = 2.46
const mix = (a: number, b: number, f: number) => a + (b - a) * f
function ease(a: number, b: number, t: number) {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// Keep the B cuff turn. The nib waits above the paper until the book settles.
export function takeFolio(p: Pose, t: number) {
  const reach = ease(.10,.44,t) * (1 - ease(.48,.72,t))
  const settle = ease(.45,.62,t) * (1 - ease(.62,1.02,t))
  p.nod += .16 * reach - .06 * settle
  p.balance = (p.balance ?? 0) - .18 * reach + .11 * settle
  p.breath += .24 * reach - .14 * settle
  p.gazeY += .13 * reach
  if (p.holding && t < .92) {
    const hover = 1 - ease(.55,.92,t)
    if (p.folioTilt) p.folioTilt *= 1.28
    p.writing = { x: -8 * hover, y: -12 * hover, lean: 0, contact: false }
  }
}

// CLOSE-07 uses real seconds for the two covers and the blink. The face
// follows the longer original expression track, compressed only at contact.
export function closeFolio(base: Pose, time: number, outcome: Outcome, from: Pose): Pose {
  const x = Math.max(0, Math.min(1, (time - .48) / .20))
  const t = time <= .48 ? time + .10 * ease(.18,.48,time)
    : time < .68 ? .58 + .76 * x : time + .66
  const ramp = (a: number, b: number) => ease(a,b,t)
  const pulse = (a: number, b: number, c: number, d: number) => ramp(a,b) * (1 - ramp(c,d))
  const success = outcome === 'done', inspect = outcome === 'error'
  const verify = inspect ? pulse(.12,.30,.41,.68) : 0
  const check = outcome === 'unknown' ? pulse(.15,.32,.42,.67) : 0
  const lift = ramp(.18,.56), brace = pulse(.34,.57,.62,.93)
  const tense = pulse(.55,.94,1.2,1.58), soften = ramp(1.25,1.82)
  const look = ramp(success ? 1.51 : inspect ? 1.67 : 1.95, success ? 1.96 : inspect ? 2.12 : 2.43)
  const page = 1 - look, settle = 1 - ramp(2.45,3.09)
  const sigh = pulse(1.41,1.54,1.64,1.90)
  const blink = ease(.56,.65,time) * (1 - ease(.71,.84,time))
  const dip = ease(.56,.68,time) * (1 - ease(.70,.86,time))
  const gather = ease(1.29,stowAt,time)
  const tuck = gather * (1 - ease(stowAt,1.95,time))
  const holding = time < stowAt
  const start = ease(0,.16,time), rest = ease(1.88,closeSpan,time)
  const follow = (initial: number, target: number, idle: number) =>
    mix(mix(initial, target, start), idle, rest)
  const mood = success ? .82 : inspect ? .24 : outcome === 'cancel' ? .04 : -.14
  const state = !holding ? '收起手账' : success ? (time < 1.13 ? '会心浅笑' : '抬眸分享')
    : inspect ? '停下复核' : outcome === 'cancel' ? '平静收尾' : '停笔确认'
  const p: Pose = {
    holding, state, speech: '', blink: Math.max(blink, from.blink * (1 - start), base.blink * rest),
    page: mix(from.page ?? 1,page,start), reading: mix(from.reading ?? 1,page,start),
    gazeX: follow(from.gazeX,(-.145 + .16*lift - .29*verify + .23*check + .06*brace)*page,base.gazeX),
    gazeY: follow(from.gazeY,(.95-.12*ramp(.58,1.34))*page - .23*check - .09*verify,base.gazeY),
    tilt: follow(from.tilt,-.12*page + .06*brace + .105*tense - (inspect ? .16 : .05)*look*settle,base.tilt),
    nod: follow(from.nod,.83*page - .095*ramp(.58,1.34)*page + .07*brace - .31*check
      + .055*sigh + .245*dip + .09*tuck,base.nod),
    breath: follow(from.breath,.12 + .14*brace + .24*tense - .35*pulse(1.39,1.82,2.11,2.76)
      + .12*Math.sin(2.6*t) - .14*tuck,base.breath),
    balance: follow(from.balance ?? 0,.21*tuck,base.balance ?? 0),
    drowsiness: follow(from.drowsiness ?? 0,.25*sigh + (inspect ? .11 : .04)*look*settle,base.drowsiness ?? 0),
    blush: follow(from.blush,success ? .115*soften*settle : 0,base.blush),
    smile: follow(from.smile,(-.32*(1-soften) - .15*verify + mood*soften)*settle,base.smile),
    brow: follow(from.brow,(-.08 - .12*brace - .25*tense - .34*verify + .16*check + (inspect ? -.19 : .12)*soften)*settle,base.brow),
    mouth: (success ? .18 : .13)*sigh, mouthShape: -.47*sigh,
    features: {
      iris: 1, open: 0, slant: 0, width: 1 - (.15 + .21*sigh)*start*(1-rest), depth: 1,
      curl: success ? .21*soften*settle : 0, pout: 0, tint: 0,
      mouthStyle: success ? 'sighSmile' : 'default',
    },
  }
  if (holding) {
    p.folioClose = { close: x*x*(1+.525*(1-x)), grip: time >= .61, wrist: -.093*gather }
    // Start at the actual last nib position. A cancelled task adds no final stroke.
    const mark = success ? ramp(0,.17) : 0
    const px = mix(from.writing?.x ?? 0,6,mark), py = mix(from.writing?.y ?? 0,13,mark)
    p.writing = { x: mix(px,-33,lift) + 14*tuck, y: mix(py,-45,lift) + 20*tuck,
      contact: success && t < .26 && py >= 8, lean: 0 }
  }
  if (time > .77 && time < 1.28) p.exhale = time - .77
  return p
}

// A single hint of displaced air. The expression and shoulder release
// carry the sigh, so the wisp has no rim, glow or trailing accent.
export function drawBreath(c:CanvasRenderingContext2D,t:number) {
  if (!(t>0 && t<.51)) return
  const u=t/.51
  const out=1-(1-u)**2
  c.save()
  c.translate(549-48*out,349+21*out-12*u*u)
  c.rotate(-.16*u)
  const scale=.54+.41*out
  c.scale(scale,scale)
  c.globalAlpha*=.255*Math.sin(Math.PI*u)**1.45
  const air=c.createLinearGradient(-17,1,20,-6)
  air.addColorStop(0,'#fffdf400')
  air.addColorStop(.24,'#fffcf4')
  air.addColorStop(.65,'#fffdf5')
  air.addColorStop(1,'#fffaf200')
  c.fillStyle=air
  c.beginPath()
  c.moveTo(21,-8)
  c.bezierCurveTo(8,-6,-8,9,-17,-1)
  c.bezierCurveTo(-6,3,6,-7,21,-8)
  c.fill()
  c.restore()
}
