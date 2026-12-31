// SPDX-License-Identifier: MPL-2.0
import type { Pose } from '../behavior'
import { variantLids, variantLowerLine, variantMouth } from './variants'

// Eyelid control points in eye-local coordinates, from temple to nose.
// The eye pair keeps the frontal spacing. Never duplicate foreshortening
// of the far eye from an oblique photograph on a frontal head.
export function lids(p:Pose,right:boolean,values:number[]) {
  if(!p.features?.accent)return values
  const {id,k}=p.features.accent
  if(p.variant)return variantLids(p.variant,k,right,p.blink,values)
  const q=k*(1-smooth(p.blink/.64))
  const s=right?1:-1
  const ref = id===4 ? [18.7+s*.4,15.2,14.9,16.7-s*.35,54.1] :
    id===2 ? [17.2,9.7,13.4,21.1,56.9] :
    id===1 ? [23.2,-3.1,-3.6,24.1,57.7] :
    id===5 ? [22,-4.1,-4.2,25,59.5] :
    [16.7,10.2+s*.35,12.8,19.1,54.9]
  return values.map((v,i)=>v+(ref[i]-v)*q)
}

export function lowerLine(p:Pose) {
  if(!p.features?.accent)return 0
  if(p.variant)return variantLowerLine(p.variant,p.features.accent.k,p.blink)
  return p.features.accent.k*(1-smooth(p.blink/.6))*(p.features.accent.id===4?1:p.features.accent.id===1?.52:.14)
}

type Pen=CanvasRenderingContext2D
const unit=(n:number)=>Math.max(0,Math.min(1,n))
const smooth=(n:number)=>unit(n)**2*(3-2*unit(n))

function oval(c:Pen,x:number,y:number,w:number,h:number,colour:string,angle=0) {
  c.fillStyle=colour
  c.beginPath()
  c.ellipse(x,y,w,h,angle,0,Math.PI*2)
  c.fill()
}

// 160034 has a wide translucent peach transition, with a small stationary
// skin highlight near each outer edge. Keep it below the lower lash.
export function shyCheeks(c:Pen,p:Pose) {
  const heat=p.features!.tint
  if(heat<.003)return
  c.save()
  for(const side of [-1,1]){
    const x=side<0?499:631, y=side<0?306:302
    c.save()
    c.translate(x,y)
    c.rotate(-.09*side)
    c.scale(54,22)
    const wash=c.createRadialGradient(.015,.035,.025,0,0,1)
    wash.addColorStop(0,'rgba(251,144,119,.39)')
    wash.addColorStop(.42,'rgba(255,166,130,.30)')
    wash.addColorStop(.75,'rgba(255,184,146,.15)')
    wash.addColorStop(1,'rgba(255,210,169,0)')
    c.globalAlpha=heat
    c.fillStyle=wash
    c.fillRect(-1,-1,2,2)
    c.restore()
    const hx=x+side*11
    const halo=c.createRadialGradient(hx,y-1,.4,hx,y-1,7.7)
    halo.addColorStop(0,'#fffdf8ee')
    halo.addColorStop(.43,'#fff4e682')
    halo.addColorStop(1,'#ffedda00')
    c.globalAlpha=heat
    c.fillStyle=halo;c.fillRect(hx-8,y-9,16,16)
    oval(c,hx,y-1.4,2.36,1.62,'#fffefa',-.16)
    oval(c,hx-side*3.1,y-.72,.72,.63,'#fff6ec')
  }
  c.restore()
}

// Shapes are registered to the same centre as the desktop lip mask.
// Separate contours let the pointed corner survive as the jaw closes.
const mouths={
  smile:{
    top:'M-17 -7.7 C-12 -8.1 -5 -9.3 1 -9.9 C7 -10.5 12 -11 14 -9.4',
    bottom:'C16.7 -7.6 17 -2.8 15.9 1.5 C14.6 7.7 10 11.1 4 11.8 C-3 12.7 -8 11.1 -10.6 6.9 Q-13.1 3 -17 -8.1Z',
    tongue:'M-6.6 12 C-10 6.8 -7 -4.3 -2.4 -7.25 Q4 -10.4 15 -9.4 L22 -6 L21 16 H-8Z',
  },
  shy:{
    top:'M-11.5 .9 C-11.9 -5 -7.2 -9.7 -.6 -9.8 C6 -9.9 11 -5.8 11.4 .55',
    bottom:'C11.6 6 8.4 8.2 5.7 8.6 Q1 10.1 -5.3 8.6 C-9 8.1 -11.3 5.8 -11.5 .9Z',
    tongue:'M-12 6 C-10 -5.1 6 -8.3 12 .4 L13 12 H-12Z',
  },
  quip:{
    top:'M-12.9 -5.6 C-11.8 -7.5 -6.4 -6.6 -1.2 -6.4 Q7.5 -6.1 13.95 -6.7',
    bottom:'Q10.6 -1.3 8.1 3.3 C6.6 6.3 4.6 6.8 1.7 6.8 L-5.8 6.6 C-11.3 6.4 -13.7 .15 -12.9 -5.6Z',
    tongue:'M-13 2 C-11 -6.4 -2 -6.7 10 -4.9 L16 5 L11 12 H-13Z',
  },
}
export function mouth(c:Pen,p:Pose) {
  if(!p.features?.accent)return false
  if(p.variant && variantMouth(c,p))return true
  const {id,k}=p.features.accent
  if(id===2 || id===5){
    if(k<.04)return false
    const pout=id===2
    c.save()
    c.scale(pout?.95:1.02,1)
    c.lineCap='round'
    c.strokeStyle=pout?'#8c504d':'#965b55'
    c.lineWidth=1.09
    c.stroke(new Path2D(pout?
      'M-5.7 1.3 Q-2.3 -1.3 .4 -.68 Q3.4 -.22 5.8 1.55':
      'M-6.9 -.86 Q-.3 2.73 6.6 -.35'))
    if(pout)oval(c,.28,2.95,2.4,.43,'#e3b5a3b0')
    c.restore()
    return true
  }
  const open=unit(p.mouth/(id===0?.68:id===1?.51:id===4?.45:.52))
  if(open<=.001)return false
  const shy=id===1
  const profile=shy?mouths.shy:id===4?mouths.quip:mouths.smile
  const path=new Path2D(profile.top+profile.bottom)
  const height=id===4?6.8:shy?9.6:11.8
  const size=id===8?.89:1
  c.save()
  c.translate(0,(1-open)*(shy?1:-.65))
  c.scale(size*((shy?.53:.78)+(shy?.47:.22)*smooth(open)),size*open)
  const inside=c.createLinearGradient(0,-height,0,height)
  inside.addColorStop(0,shy?'#e89f89':id===4?'#d77d77':'#b45054')
  inside.addColorStop(.39,shy?'#ffccb1':'#ed887e')
  inside.addColorStop(1,'#a84946')
  c.fillStyle=inside;c.fill(path)
  c.save()
  c.clip(path)
  const tongue=c.createLinearGradient(-3,-height,2,height)
  tongue.addColorStop(0,shy?'#ffbca8':'#f9a492')
  tongue.addColorStop(.46,'#ffd2b7')
  tongue.addColorStop(1,'#fff0d7')
  c.fillStyle=tongue
  const line=new Path2D(profile.tongue)
  c.fill(line)
  c.lineWidth=.83
  c.strokeStyle=shy?'#d4706866':'#9c414790'
  c.stroke(line)
  c.restore()
  const rim=c.createLinearGradient(0,-height,0,height)
  rim.addColorStop(0,'#814040')
  rim.addColorStop(.48,'#ae6154')
  rim.addColorStop(1,'#c584694d')
  c.strokeStyle=rim
  c.lineJoin='round'
  c.lineWidth=Math.min(3,1.03/Math.max(.42,open))
  c.stroke(path)
  c.restore()
  return true
}
