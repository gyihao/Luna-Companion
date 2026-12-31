// SPDX-License-Identifier: MPL-2.0
import { act, durations, sampleTime } from './acting'
import { gestureMotion, moveHold, type Hold } from './timing'
import { teaDuration, teaLift, teaPose } from '../tea'
import { variantBodyDelta, type ReactionVariant } from './variants'

// Coordinates in the Idle 02 drawing. P8 moves this whole reference down,
// including the shoulder, elbow and contact points.
export const W=1086,H=2240
const ease=(a:number,b:number,x:number)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}

function gesturePose(id:number,u:number,sit:boolean,variant?:ReactionVariant) {
  const p=act(id,u,sit,variant)
  if (variant || !p.features) return p
  // Hold one illustrated mouth throughout the pose, including a slightly
  // parted smile. The rub and the brief laugh keep their own expressions.
  const rise=(a:number,b:number)=>ease(a,b,u)
  if (id===0 || id===4 || id===7 || id===8) {
    const k=id===7 ? rise(.35,.56)*(1-rise(.685,.865)) : rise(.14,.32)*(1-rise(.54,.77))
    p.mouth=.321*k
    p.mouthShape=.149*k
  }
  if (id===1 || id===3) {
    p.mouth=p.mouthShape=0
    const weight=rise(.025,.275)*(1-rise(.695,.965))
    const mix=(x:number,y:number)=>x+(y-x)*weight
    if (id===1) {
      p.features.width=mix(p.features.width,.73)
      p.features.pout=mix(p.features.pout,.36)
      p.gazeX=mix(p.gazeX,.31)
      p.gazeY=mix(p.gazeY,.14)
    } else {
      p.smile=mix(p.smile,.46)
      p.gazeY=mix(p.gazeY,.125)
    }
  }
  if (id===2 || id===3 || id===7 || id===8) p.blink=0
  const dip=1-rise(0,.235)+rise(.79,1)
  p.nod+=.255*dip
  p.breath-=.46*dip
  return p
}

// Hand-drawn overlaps stay intact. The head is a rigid piece down through
// the chin. Long hair follows the turn later than the temple locks.
export function skeleton(drop:number) {
  const sit=drop>0
  const cols=140,rows=270,n=cols+1
  const uv=new Float32Array(2*n*(rows+1))
  const xy=new Float32Array(uv.length)
  const indices=new Uint16Array(6*cols*rows)
  const stride=12
  const joints=new Float32Array(stride*uv.length/2)
  for(let j=0,k=0,i=0;j<=rows;j++)for(let l=0;l<=cols;l++,k++){
    const x=l*W/cols,y=j*H/rows-drop
    const center=560-46*ease(275,890,y),r=Math.abs(x-center)
    const hairline=(x<center ? 173 : 166)+54*ease(420,566,y)-76*ease(590,845,y)+196*ease(850,1170,y)
    const side=x<center ? -1 : 1
    const free=ease(178,245,r-.35*Math.max(0,y-409))
    const hair=ease(284,463,y)*Math.max(free,ease(hairline-8,hairline+54,r))*
      (1-ease(sit?945:1093,sit?1120:1250,y)*(1-.88*free))
    const skull=(1-ease(377,475,y))*(1-hair)+(1-ease(312,725,y))*hair
    const depth=ease(282,1115,y)
    const hip=1-ease(486,sit?972:1192,y)
    const bodice=(1-skull)*(1-hair)*(1-ease(483,827,y))
    const fall=1-ease(980,sit?1160:1275,y)
    const q=k*stride
    joints[q]=x;joints[q+1]=y;joints[q+2]=skull;joints[q+3]=hair
    joints[q+4]=hip;joints[q+5]=bodice;joints[q+6]=hair*depth*fall
    joints[q+7]=side;joints[q+8]=free;joints[q+9]=1-ease(0,164,y)
    joints[q+10]=1-ease(520,830,y);joints[q+11]=fall
    uv[2*k]=l/cols;uv[2*k+1]=j/rows
    if(j<rows&&l<cols) {
      indices.set([k,k+1,k+n,k+1,k+n+1,k+n],i);i+=6
    }
  }
  function sample(id:number|'tea',time:number,variant?:ReactionVariant,wearing=false,hold?:Hold){
    const u=id==='tea'?time/teaDuration:sampleTime(id,time)
    const before=(t:number)=>id==='tea'?teaPose(time-t):gesturePose(id,sampleTime(id,time-t/durations[id]),sit,variant)
    const p=before(0),lid=before(.032),mid=before(.104),tail=before(.208)
    let sway=0
    if(hold && id!=='tea'){
      sway=gestureMotion(id,p,hold,0)
      gestureMotion(id,lid,hold,.032)
      gestureMotion(id,mid,hold,.104)
      gestureMotion(id,tail,hold,.208)
    }else if(hold){
      moveHold(p,hold,0)
      moveHold(lid,hold,.032)
      moveHold(mid,hold,.104)
      moveHold(tail,hold,.208)
    }
    const arc=(a:number,b:number,c:number,d:number)=>ease(a,b,u)*(1-ease(c,d,u))
    // One change of support or a short breath. Negative values lift the
    // shoulder line. Some reactions start with a counter-movement.
    let shift=0,rise=0,roll=0,near=0
    if(id==='tea'){
      const lift=teaLift(time)
      shift=-2.4*lift;rise=-2.2*lift;roll=-.004*lift
    }else if(id===0){
      const lift=arc(.11,.34,.56,.84)
      shift=-9*lift+2*arc(.056,.113,.137,.22)
      rise=-4.7*lift;roll=-.014*lift;near=-.005*lift
    }else if(id===1){
      const shrink=arc(.124,.354,.52,.86)
      shift=8.8*shrink-1.9*arc(.584,.69,.763,.925)
      rise=-6.6*arc(.114,.25,.329,.55)+3*arc(.354,.547,.62,.906)
      roll=.017*shrink;near=-.009*shrink
    }else if(id===2){
      const lean=arc(.184,.425,.533,.874)
      shift=11.5*lean-2.6*arc(.042,.153,.166,.289)
      rise=-3*arc(.059,.193,.28,.518)+1.4*lean
      roll=.019*lean;near=.009*lean
    }else if(id===3){
      const lean=arc(.104,.36,.571,.916)
      shift=-9.6*lean;rise=5.2*lean+2.8*arc(.586,.71,.741,.909)
      roll=-.014*lean;near=.023*lean
    }else if(id===4){
      const stop=arc(.063,.21,.51,.782)
      shift=7.9*stop-4.2*arc(.259,.363,.557,.831)
      rise=-4.8*stop+4.1*arc(.28,.414,.557,.736)
      roll=-.018*stop;near=-.012*stop
    }else if(id===5){
      const sink=arc(.19,.554,.588,.75)
      const start=arc(.639,.732,.764,.916)
      shift=13*sink-3*start;rise=8.8*sink-4*start
      roll=.016*sink-.006*start;near=.012*sink
    }else if(id===6){
      const lean=arc(.127,.347,.542,.892)
      const first=arc(.226,.303,.324,.429)
      const second=arc(.401,.46,.49,.575)
      shift=7.6*lean-2.4*arc(.49,.592,.65,.876)
      rise=-3.2*first-2*second+1.94*arc(.325,.44,.63,.886)
      roll=.015*lean-.005*second;near=.006*lean
    }else if(id===7){
      const lean=arc(.126,.423,.706,.98)
      shift=-9.5*lean+1.1*arc(.009,.093,.118,.23)
      rise=3.24*lean+1.92*arc(.622,.709,.72,.841)
      roll=-.018*lean;near=.011*lean
    }else{
      const poise=arc(.073,.241,.456,.723)
      const tap=arc(.299,.38,.409,.579)
      shift=7.68*poise-3.22*arc(.537,.703,.742,.96)
      rise=-3.2*poise+2.66*tap
      roll=-.017*poise+.01*tap;near=-.004*poise+.007*tap
    }
    if(id!=='tea'){
      const delta=variantBodyDelta(id,variant,u)
      shift+=delta.shift+sway;rise+=delta.rise;roll+=delta.roll-.00095*sway
    }
    shift*=sit?.68:1
    rise*=sit?.94:1
    const lift=rise-1.62*p.breath
    const a=p.tilt*.064, c=Math.cos(a)*(1+near)-1, s=Math.sin(a)*(1+near)
    const dx=p.gazeX*2.8+p.tilt*2.1,dy=p.nod*11
    const nod=lift+dy
    // Idle 02 has ten pixels of headroom. Keep the crown within the
    // canvas, absorbing only the excess upward travel in the top locks.
    // The headband has two high points, one on each side of the crown.
    const guard=Math.max(0,-6-(nod-c*393+(wearing?-170*Math.abs(s):s*(-3))))
    const swing=(.28*p.tilt+.46*mid.tilt+.26*tail.tilt)
    const bow=(tail.tilt-p.tilt)*11
    const tip=(tail.tilt-mid.tilt)*13+tail.tilt*2
    const damping=1-ease(.87,1,u)
    for(let q=0,i=0;q<xy.length;q+=2,i+=stride) {
      const x=joints[i],y=joints[i+1]
      xy[q]=x;xy[q+1]=y+drop
      if(y>1360)continue
      const head=joints[i+2], hair=joints[i+3], hip=joints[i+4], chest=joints[i+5]
      const end=joints[i+6],side=joints[i+7],free=joints[i+8]
      const rx=x-560,ry=y-399
      const tx=dx+rx*c-ry*s,ty=dy+rx*s+ry*c
      const envelope=hip*(1-.23*hair)
      const slope=roll*.45*rx*chest
      const drag=(bow*(1-free*.25)+side*(.92*tail.breath-.56*p.breath))*damping
      xy[q]+=shift*envelope+head*tx+chest*(rx*(near*.44+.007*p.breath)-ry*roll*.53)+
        hair*(1-head)*joints[i+11]*(swing*3.8+drag*.43)+end*(tip*damping+side*mid.breath*2.3)
      xy[q+1]+=lift*hip+head*ty+chest*(slope+ry*near*.26)+guard*joints[i+9]+
        hair*(1-head)*joints[i+10]*(mid.nod*4+rx*s*.31)+end*drag*.36
    }
    // Sample the same vertices for moving contacts (chin, shoulder and
    // cheek). The arm registration uses the same local y for sit and stand.
    function joint(x:number,y:number):[number,number] {
      const a=x*cols/W,b=(y+drop)*rows/H,idx=2*(Math.floor(b)*n+Math.floor(a))
      const f=a%1,g=b%1
      function pos(q:number){
        const k=idx+q,j=k+n*2
        return (xy[k]*(1-f)+xy[k+2]*f)*(1-g)+(xy[j]*(1-f)+xy[j+2]*f)*g
      }
      return [pos(0),pos(1)-drop]
    }
    return {p,lid,joint,u}
  }
  return {sample,uv,xy,indices,cols,rows}
}
