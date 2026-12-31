// SPDX-License-Identifier: MPL-2.0
import type { Pose } from '../behavior'
import type { MoodId } from '../../shared/types'
import { applyVariantPose, validVariantFor, type ReactionVariant } from './variants'

// All timing is local to the selected take. Seeking, pausing and switching
// between the chair and standing must sample the same moment.
export const durations = [1.3, 1.7, 1.2, 1.8, 1.5, 2.3, 1.4, 2.2, 1.4]
export const peaks = [.34, .37, .34, .36, .34, .44, .37, .34, .35]
const keyPose = [.46, .45, .43, .48, .43, .50, .44, .48, .40]
const pace = [.38, .44, .38, .40, .34, .56, .46, .32, .38]

// A quick pickup, time to read the drawing and a short release. The two
// parabolas have matching velocity at the accent. Move through the pose
// even during the hold so eyes, fingers and hair never stop together.
export function sampleTime(id: number, time: number): number {
  if (time <= 0) return 0
  if (time >= 1) return 1
  const t = peaks[id], phase = keyPose[id], velocity = pace[id]
  const x = time - t
  const bend = x < 0 ? (velocity*t-phase)/(t*t) :
    (1-phase-velocity*(1-t))/((1-t)*(1-t))
  return phase + x * (velocity + x*bend)
}

// Touch and chat responses linger at the accent, without freezing the drawing.
export const lingerSeconds = .25
export function responseTime(id: number, elapsed: number, linger: boolean) {
  const d=durations[id]
  if (!linger) return elapsed/d
  const f=Math.min(1,Math.max(0,(elapsed-d*(peaks[id]-.11))/(d*.31+lingerSeconds)))
  return (elapsed-lingerSeconds*f*f*(3-2*f))/d
}

export function bookExpression(id: number, u: number, seated: boolean, waiting: boolean, mood?: MoodId, variant?: ReactionVariant) {
  const time=sampleTime(id,u)
  const expression=act(id,time,seated,variant)
  // No raised finger or supporting palm while both hands hold the book.
  if(id===8) expression.gazeX*=.18
  if(id===7) expression.tilt*=.56
  if(waiting) expression.state='抬眸提醒'
  shade(expression,mood,time,id)
  return expression
}

// Seek the same drawn landmark when the viewer changes speed.
export function timeForPose(id: number, phase: number): number {
  let lo = 0, hi = 1
  for (let step=0; step<20; step++) {
    const middle = (hi+lo)/2
    if (sampleTime(id,middle) < phase) lo = middle
    else hi = middle
  }
  return (hi+lo)/2
}
export const names = ['得意', '微恼', '疑惑', '关切', '轻嗔', '微困', '莞尔轻笑', '托腮倾听', '竖指提醒']

function ease(t: number) {
  const v = Math.min(1, Math.max(0, t))
  return v * v * (3 - 2 * v)
}

export function act(id: number, u: number, sit: boolean, variant?: ReactionVariant): Pose {
  // a..b approach, b..c rest, c..d release. Eyes arrive independently of
  // head rotation. Avoid tracking a continuous sinusoid with the pupils.
  const arc = (a: number, b: number, c: number, d: number) =>
    ease((u - a) / (b - a)) * ease((d - u) / (d - c))
  const p: Pose = {
    blink: 0, drowsiness: 0, gazeX: 0, gazeY: 0, tilt: 0, nod: 0,
    smile: 0, blush: 0, brow: 0, mouth: 0, mouthShape: 0,
    breath: 0, state: names[id] ?? '', speech: '',
  }
  // Keep the eye spacing and chin fixed. Each pose has its own lid line,
  // iris, mouth and cheek colour. All offsets vanish at either end.
  const hold = arc(.065, .296, .64, .937)
  const soft = arc(.49, .665, .813, .97)
  const valid = validVariantFor(id, variant)
  if (valid) return applyVariantPose(id, valid, u, sit, p)
  const f: NonNullable<Pose['features']> = p.features = {
    iris: 1, open: 0, slant: 0, width: 1, depth: 1, curl: 0, pout: 0, tint: 0,
  }
  switch (id) {
    case 0: {
      // 083056: amused eyes above an open, confident vowel.
      const say = arc(.234,.383,.5,.635)
      p.blink = 0
      p.tilt = (sit ? .89 : .99)*arc(.128,.389,.548,.912)
      p.nod = -.75*hold + .17*say
      p.gazeX = -.35*arc(.072,.159,.53,.733)
      p.gazeY = .19*hold - .15*soft
      p.drowsiness = .52*hold
      p.brow = -.31*hold + .22*soft
      p.mouth = .68*say
      p.mouthShape = .68*say
      p.smile = .99*arc(.065,.204,.625,.944)
      p.blush = .37*hold
      p.breath = .83*arc(.06,.29,.42,.72)
      f.iris -= .045*hold
      f.slant = 6.3*hold
      f.open = 1.8*hold
      f.width += .33*say
      f.depth += 1.32*say
      f.curl = .95*say
      f.tint = .16*hold
      break
    }
    case 1: {
      // 160034: the colour arrives first. She holds eye contact for the
      // reply, breaks off, and adds a much smaller second syllable.
      const flinch = arc(.037,.123,.169,.306)
      const reply = arc(.207,.335,.468,.584)
      const retort = arc(.547,.627,.659,.735)
      p.gazeX = .51*flinch - .058*hold + .31*arc(.695,.77,.794,.892)
      p.gazeY = .21*flinch - .2*hold + .16*soft
      p.blink = arc(.102,.134,.153,.203)
      p.drowsiness = .08*hold
      p.nod = .28*flinch - .41*reply + .19*retort
      p.tilt = .26*flinch - .16*hold + .37*soft
      p.brow = .47*flinch - .53*hold
      p.blush = .99*arc(.045,.253,.758,.976)
      p.smile = -.88*hold + .08*soft
      p.mouth = .51*reply + .29*retort
      p.mouthShape = -.64*reply - .14*retort
      p.breath = .53*arc(.048,.174,.223,.46) - .38*arc(.327,.51,.609,.888)
      f.open = 5*hold
      f.iris += .112*hold
      f.slant = 3.3*hold
      f.width += .62*reply + .14*retort
      f.depth += .54*reply + .27*retort
      f.tint = p.blush
      break
    }
    case 2: {
      const glance = arc(.062,.129,.231,.312)
      const watch = arc(.175,.328,.628,.86)
      p.gazeX = -.56*glance - .19*arc(.235,.34,.467,.526) + .29*watch
      p.gazeY = .13*watch - .18*glance
      p.brow = .41*arc(.03,.126,.21,.354) - .22*watch
      p.drowsiness = .54*watch
      p.blink = arc(.679,.709,.725,.783)
      p.tilt = (sit ? 1.38 : 1.26)*arc(.13,.36,.584,.91) + .085*arc(.211,.31,.334,.444)
      p.nod = -.32*arc(.086,.22,.245,.397) + .23*arc(.268,.47,.627,.898) + .21*watch
      p.smile = -.93*watch
      f.pout = arc(.139,.344,.51,.789)
      p.breath = .46*arc(.11,.33,.442,.79)
      f.slant = 3.9*watch
      f.width -= .26*watch
      f.iris += .066*watch
      break
    }
    case 3: {
      // 222232: look down gently, let the hand reach, then nod.
      const nod = arc(.585,.698,.72,.885)
      p.tilt = (sit ? 1.01 : 1.12)*arc(.089,.39,.633,.928)
      p.brow = -.14*hold + .13*soft
      p.drowsiness = .54*hold + .18*soft
      p.gazeY = .28*hold - .07*soft
      p.gazeX = -.18*hold
      p.blink = arc(.612,.653,.671,.736)
      p.smile = .25*arc(.168,.406,.76,.953)
      p.nod = (sit ? .63 : .56)*hold + .423*nod
      p.blush = .64*arc(.144,.422,.67,.954)
      p.breath = .51*arc(.084,.253,.456,.576) - .43*nod
      f.open = -1.7*hold
      f.slant = 2.1*hold
      f.width -= .36*hold
      f.iris += .055*hold
      f.tint = p.blush
      break
    }
    case 4: {
      // 172228: a sidelong glance and one lifted corner.
      const aside = arc(.122,.266,.461,.708)
      const quip = arc(.253,.371,.462,.593)
      p.blink = 0
      p.tilt = .91*arc(.113,.342,.575,.884)
      p.nod = -.49*hold + .18*quip
      p.gazeX = -.66*aside + .11*soft
      p.gazeY = .18*hold
      p.brow = -.24*hold + .16*soft
      p.drowsiness = .38*hold
      p.smile = .86*arc(.122,.278,.676,.888)
      p.mouth = .45*quip
      p.mouthShape = .26*quip
      p.breath = -.55*arc(.118,.352,.437,.702)
      f.iris -= .105*hold
      f.slant = 6.4*hold
      f.width += .14*quip
      f.depth += .68*quip
      f.curl = arc(.138,.29,.578,.803)
      break
    }
    case 5: {
      // The lids give way before the chin dips. She catches herself, looks
      // back up, and settles with a trace of lingering sleepiness.
      const tired = arc(.041, .334, .574, .732)
      const dip = arc(.32, .552, .574, .724)
      const wake = arc(.612, .707, .729, .817)
      p.drowsiness = .97 * tired + .29 * arc(.723, .803, .843, .975)
      p.gazeX = .15 * arc(.044, .205, .309, .461) - .16 * wake
      p.gazeY = .62 * arc(.021, .244, .524, .657) - .25 * wake
      p.blink = arc(.348, .439, .566, .68)
      p.brow = -.14 * tired + .54 * wake
      p.tilt = (sit ? .98 : .84) * arc(.147, .525, .584, .855)
      p.nod = .39 * tired + (sit ? .95 : .81) * dip - .26 * wake
      p.smile = -.48 * tired
      p.mouth = .128 * arc(.24, .452, .534, .663)
      p.mouthShape = -.69 * arc(.286, .418, .556, .675)
      p.breath = -.82 * arc(.126, .502, .586, .738) + .47 * wake
      const greet = arc(.62,.732,.844,.975)
      p.brow += (.035-p.brow)*greet
      p.gazeX += (.035-p.gazeX)*greet
      p.gazeY += (-.04-p.gazeY)*greet
      p.drowsiness += (.12-p.drowsiness)*greet
      p.smile += .36*arc(.705,.816,.852,.967)
      p.blush = .39*greet
      p.nod += .37*greet
      p.tilt += .45*greet
      f.iris += .085*greet
      f.open = 3.4*greet
      f.width -= .36*greet
      f.tint = p.blush
      break
    }
    case 6: {
      p.eyeAccent = 'laugh'
      // P0-04 restrained noblewoman chuckle: symmetric crescent eyes, flat relaxed
      // brows, compact modest open smile, zero blush, and calm open-eye recovery.
      const laugh=arc(.047,.248,.675,.971)
      const chuckle=arc(.271,.352,.392,.5)
      const echo=arc(.447,.504,.527,.61)
      const back=arc(.53,.63,.765,.937)
      p.gazeX=-.32*arc(.025,.088,.117,.208)+.20*arc(.497,.557,.603,.66)
      p.gazeY=.20*arc(.115,.243,.496,.557)-.16*back
      p.brow=.24*laugh+.04*back
      p.blink=arc(.235,.320,.495,.585)
      p.drowsiness=.42*laugh+.06*chuckle-.16*back
      p.smile=.62*laugh-.10*echo+.14*back
      p.mouth=.11*chuckle+.07*echo+.10*arc(.26,.35,.47,.56)
      p.mouthShape=.12*laugh
      p.blush=0
      p.tilt=(sit?.44:.38)*arc(.128,.393,.524,.906)
      p.nod=-.28*arc(.076,.192,.226,.302)+.28*chuckle+.18*echo+.08*back
      p.breath=.74*arc(.05,.195,.241,.37)-.42*chuckle-.32*echo+.24*back
      if(laugh>.005) { f.browStyle='flat'; f.mouthStyle='laughPetite' }
      f.width=1-.18*laugh
      f.depth=1-.26*laugh
      const easeBack = arc(.566,.697,.825,.973)
      p.smile += (.16-p.smile)*easeBack
      p.brow += (.04-p.brow)*easeBack
      p.gazeY += (.04-p.gazeY)*easeBack
      p.drowsiness += (.10-p.drowsiness)*easeBack
      p.tilt += .18*easeBack
      f.tint = 0
      break
    }
    case 7: {
      // 155404 -> 155406. The eyes soften first. Keep the supporting
      // hand anchored through the later blink and the separate nod.
      const lean = arc(.088,.384,.7,.966)
      const listen = arc(.055,.244,.701,.95)
      const open = ease((u-.383)/.196)
      const nod = arc(.68,.79,.821,.931)
      p.gazeX = -.31*arc(.014,.073,.103,.207) + .06*listen
      p.gazeY = (.16-.21*open)*listen
      p.drowsiness = (.63-.53*open)*listen
      p.brow = (-.31+.47*open)*listen
      // Both stills have a short downturned mouth, including the open gaze.
      p.smile = (-1.17+.2*open)*listen
      f.pout = (.28-.09*open)*listen
      p.blush = .09*listen + .34*arc(.418,.585,.758,.946)
      p.blink = arc(.748,.797,.816,.889)
      p.nod = .39*listen + .43*nod
      p.tilt = -(sit ? 1.44 : 1.33)*lean + .113*nod
      p.breath = .58*arc(.071,.239,.348,.535) - .489*arc(.413,.647,.69,.88)
      f.iris += (.082+.04*open)*listen
      f.slant = (5.8-4.7*open)*listen
      f.open = (1.2+3.9*open)*listen
      f.width -= (.48-.065*open)*listen
      f.tint = p.blush
      break
    }
    case 8: {
      p.eyeAccent = 'remind'
      const tap = arc(.265,.384,.44,.568)
      p.gazeX = 1.34*arc(.019,.083,.151,.217) - .196*arc(.17,.235,.415,.564)
      p.gazeY = .37*arc(.02,.09,.13,.197) + .14*hold - .12*soft
      p.brow = .12*hold
      p.blink = arc(.514,.553,.572,.641)
      p.smile = .66*arc(.125,.261,.571,.778) + .27*soft
      p.drowsiness = .39*hold
      p.mouth = .52*tap
      p.mouthShape = .58*tap
      p.nod = -.42*hold + .07*tap + .204*soft
      p.tilt = .69*hold - .23*soft
      p.breath = .705*arc(.054,.188,.302,.494) - .37*arc(.438,.56,.654,.854)
      f.iris -= .04*hold
      f.slant = 3.5*hold
      f.width += .17*tap
      f.depth += 1.08*tap
      f.curl = .69*tap
      f.tint = .15*hold
      break
    }
  }
  return refine(p,id,u)
}

// Resolve gaze and head movement before sampling the delayed eyelids,
// hair and fingertips. The closed-eye laugh and listening poses stay intact.
function refine(p: Pose, id:number, u:number): Pose {
  if(id===3 || id===6 || id===7) return p
  const arc=(a:number,b:number,c:number,d:number)=>ease((u-a)/(b-a))*ease((d-u)/(d-c))
  const k=id===5 ? arc(.607,.722,.848,.982) : arc(.025,.211,.69,.935)
  if(!k)return p
  const to=(v:number,w:number)=>v+(w-v)*k
  const f=p.features!
  f.accent={id,k}
  switch(id){
    case 0: case 8:
      p.tilt*=1-.28*k
      p.gazeX*=1-(id===0?.6:.35)*k
      p.gazeY=to(p.gazeY,.10)
      f.iris=to(f.iris,1.03)
      break
    case 1:
      f.iris=to(f.iris,1.097)
      p.gazeX=to(p.gazeX,-.025)
      p.gazeY=to(p.gazeY,-.025)
      break
    case 2:
      // 155404. Maintain direct eye contact through the whole thought.
      p.gazeX=0
      p.gazeY=-.036*k
      p.brow=to(p.brow,-.38)
      p.tilt*=1-.6*k
      p.nod=to(p.nod,.22)
      p.drowsiness=to(p.drowsiness??0,.34)
      f.iris=to(f.iris,1.075)
      f.width=to(f.width,.48)
      f.pout*=1-.44*k
      break
    case 4:
      // 172228. A soft check to the side, no pinching the outer corner.
      p.tilt*=1-.4*k
      p.gazeX=to(p.gazeX,-.39)
      p.gazeY=to(p.gazeY,.11)
      p.brow=to(p.brow,-.075)
      f.iris=to(f.iris,1.006)
      break
    case 5:
      p.tilt*=1-.34*k
      p.gazeY=to(p.gazeY,-.16)
      f.iris=to(f.iris,1.111)
      f.width=to(f.width,.425)
      break
  }
  return p
}

// Keep each approved drawing's native expression. A different mood may add
// a secondary cue (e.g. embarrassment while crossing the arms), without
// moving contact points or changing the hand, gaze target or blink timing.
const nativeMood: readonly MoodId[] = ['smug','blush','thinking','idle','annoyed','sleepy','smug','idle','annoyed']
export function shade(p: Pose, mood: MoodId | undefined, u: number, gesture?: number) {
  if (!mood || mood==='idle' || (gesture!==undefined && nativeMood[gesture]===mood)) return
  const k = ease(u/.23)*ease((1-u)/.35)*(gesture===undefined ? 1 : .55)
  const toward = (from:number, to:number) => from + (to-from)*k
  switch(mood) {
    case 'blush':
      // A second cue can deepen the painted blush without clipping it.
      if (p.features) {
        p.blush += (1-p.blush)*.72*k
        p.features = {...p.features, tint: p.features.tint+(1-p.features.tint)*.72*k}
      } else p.blush = Math.max(p.blush, .72*k)
      break
    case 'smug':
      p.smile = toward(p.smile,.62)
      break
    case 'annoyed':
      p.brow = toward(p.brow,-.46)
      p.smile = toward(p.smile,-.49)
      break
    case 'thinking':
      p.brow = toward(p.brow,.32)
      p.smile = toward(p.smile,-.28)
      break
    case 'surprised':
      p.brow = toward(p.brow,.68)
      p.mouth = Math.max(p.mouth,.18*k*ease((.68-u)/.3))
      break
    case 'sleepy':
      p.drowsiness = Math.max(p.drowsiness??0,.63*k)
      break
  }
}
