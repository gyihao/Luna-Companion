// SPDX-License-Identifier: MPL-2.0
import { durations } from './acting'
import { loadRubLids } from './rub-lids'
import type { TeaSheet } from '../tea'
import type { ReactionVariant } from './variants'

// 01–09 use painted cels. Bind them to the moving shoulder and a second
// point of contact. Body motion is expressed in native portrait pixels.
type Pair=[number,number]
type Joint=(x:number,y:number)=>Pair
type Cel={pic:HTMLCanvasElement,x:number,y:number}
export type Cels=Record<string,Cel>
export interface ReactionSheet {
  width:number
  height:number
  shoulders:[Pair,Pair]
  rest:[Pair,Pair]
  takes:{layers:string[],elbow?:Pair,tip?:Pair,support?:Pair,wrist?:Pair}[]
  cels:Record<string,{src:string,bounds:[number,number,number,number]}>
  rubLids?:string
  tea?:TeaSheet
}

export async function decode(sheet:ReactionSheet,key:string){
  const image=new Image()
  image.src=sheet.cels[key].src
  await image.decode()
  if(image.naturalWidth!==sheet.width || image.naturalHeight!==sheet.height)
    throw Error('手势图层尺寸不符 '+key)
  return image
}

// Loading one response should not decode the entire wardrobe. Keep only the visible
// rectangles and a margin for filtered edge pixels, in original coordinates.
// The shy retort and the laugh share the loose hand beside the hair.
const handTake = (id:number) => id===1 ? 6 : id

export function loadCels(sheet:ReactionSheet){
  const pending=new Map<string,Promise<Cel>>()
  const cels:Cels={}
  async function crop(key:string):Promise<Cel>{
    const image=await decode(sheet,key)
    const [l,t,w,h]=sheet.cels[key].bounds
    const pic=document.createElement('canvas')
    pic.width=w+8;pic.height=h+8
    pic.getContext('2d')!.drawImage(image,l,t,w,h,4,4,w,h)
    return {pic,x:l-4,y:t-4}
  }
  async function ready(id:number){
    const layers=sheet.takes[handTake(id)].layers
    const keys=id===5 && sheet.rubLids ? [...layers,'reach/lids'] : layers
    await Promise.all(keys.map(async key=>{
      if(cels[key])return
      let task=pending.get(key)
      if(!task)pending.set(key,task=key==='reach/lids'?loadRubLids(sheet.rubLids!):crop(key))
      try{cels[key]=await task}
      catch(error){
        // An unavailable optional lash pair leaves the normal blink intact.
        if(key!=='reach/lids')throw error
      }finally{pending.delete(key)}
    }))
    return cels
  }
  return {ready,cels}
}

export const handNotes=[
  '指尖轻挑鬓边的一缕头发',
  '手停在发边，脸红着辩解',
  '一手托肘，指尖轻抵下颌',
  '向你伸出手，掌心稍稍朝上',
  '双臂交叠，悄悄收紧',
  '抬手轻揉眼尾，指尖慢慢挪开',
  '手腕放松，指尖轻拢鬓发，肩头随笑声微动',
  '掌心贴住脸颊，另一只手轻托肘下',
  '食指轻点一下，腕先收，肘稍后放松',
]
// Centre and field width for a second camera on the relevant hand.
export const lenses=[
  [694,513,520],[692,468,514],[613,565,736],
  [841,699,488],[552,688,606],[427,400,554],
  [695,454,492],[522,525,752],[803,458,466],
]
const smooth=(x:number)=>{const a=Math.min(1,Math.max(0,x));return a*a*(3-2*a)}
// Both the fingertip and the outer eyelid follow this one stroke, including
// the return pass. u is the pose phase, not elapsed wall time.
export function rubStroke(u:number) {
  const beat=(a:number,b:number,d:number,e:number)=>smooth((u-a)/(b-a))*smooth((e-u)/(e-d))
  return beat(.34,.45,.48,.55)-.76*beat(.47,.54,.57,.65)
}
function offset([x,y]:Pair,dx=0,dy=0):Pair{return [x+dx,y+dy]}
export function perform(c:CanvasRenderingContext2D,sheet:ReactionSheet,cels:Cels,id:number,u:number,sit:boolean,joint:Joint,time:number,variant?:ReactionVariant){
  const beat=(a:number,b:number,d:number,e:number)=>smooth((u-a)/(b-a))*smooth((e-u)/(e-d))
  const at=(p:Pair)=>joint(...p)
  // Local axis through a joint and a known landmark. Only its projected
  // length changes, within a small bound. Cuff width is kept constant.
  function pin(key:string,a:Pair,b:Pair,A:Pair,B:Pair,minimum=.966,maximum=1.034){
    const {pic,x,y}=cels[key]
    const ang=Math.atan2(b[1]-a[1],b[0]-a[0])
    const turn=Math.atan2(B[1]-A[1],B[0]-A[0])
    const k=Math.hypot(B[1]-A[1],B[0]-A[0])/Math.hypot(b[1]-a[1],b[0]-a[0])
    c.save()
    c.translate(...A);c.rotate(turn);c.scale(Math.max(minimum,Math.min(k,maximum)),1)
    c.rotate(-ang);c.translate(-a[0],-a[1]);c.drawImage(pic,x,y);c.restore()
  }
  function pivot(key:string,a:Pair,A:Pair,angle=0){
    const {pic,x,y}=cels[key]
    c.save();c.translate(...A);c.rotate(angle);c.drawImage(pic,x-a[0],y-a[1]);c.restore()
  }
  // Carry the next pivot through its parent's rotation. The hand stays
  // tucked behind the lace, without stretching the sleeve to reach it.
  function follow(origin:Pair,target:Pair,point:Pair,turn:number):Pair{
    const x=point[0]-origin[0],y=point[1]-origin[1],cos=Math.cos(turn),sin=Math.sin(turn)
    return [target[0]+x*cos-y*sin,target[1]+x*sin+y*cos]
  }
  const [L,R]=sheet.shoulders
  // Per-take landmarks are validated when the registry is built.
  const take=sheet.takes[handTake(id)],layers=take.layers,e=take.elbow!,tip=take.tip!
  // 01/02/07/09 share the viewer-left behind-back sleeve trimmed flush along the
  // diagonal skirt waistline. Map its layers together via the 3-point affine transform
  // anchored on the deforming torso/waist mesh so stand and sit stay seam-locked.
  const [x0,y0]=L
  const x1=356,y1=880,x2=414,y2=816
  const [u0,v0]=at(L),[u1,v1]=at([x1,y1]),[u2,v2]=at([x2,y2])
  const det=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
  function backSleeve(keys:readonly string[]){
    if(Math.abs(det)<1e-4){
      for(const key of keys)pivot(key,L,[u0,v0],0)
      return
    }
    const a=((u1-u0)*(y2-y0)-(u2-u0)*(y1-y0))/det
    const cc=((x1-x0)*(u2-u0)-(x2-x0)*(u1-u0))/det
    const b=((v1-v0)*(y2-y0)-(v2-v0)*(y1-y0))/det
    const d=((x1-x0)*(v2-v0)-(x2-x0)*(v1-v0))/det
    const tx=u0-a*x0-cc*y0
    const ty=v0-b*x0-d*y0
    c.save()
    c.transform(a,b,cc,d,tx,ty)
    for(const key of keys){
      const {pic,x,y}=cels[key]
      c.drawImage(pic,x,y)
    }
    c.restore()
  }
  const lag=beat(.18,.43,.605,.957)
  if(id===0){
    backSleeve([layers[0]])
    const catchLock=beat(.06,.22,.64,.90)
    const settle=beat(.30,.46,.58,.84)
    const finger=tip
    pin(layers[1],e,finger,offset(at(e),1.4*catchLock,-1.2*lag),
      offset(at(finger),3.6*catchLock-2.0*settle,-3.4*catchLock+2.2*settle))
  }else if(id===2){
    const check=beat(.04,.18,.72,.94)
    const touch=beat(.20,.36,.52,.66)
    const E=offset(at(e),-2.2*check,-3.0*check-1.1*touch)
    pin(layers[0],L,take.support!,at(L),offset(E,-6,36))
    pin(layers[1],R,e,at(R),E)
    const finger=tip
    pin(layers[2],e,finger,E,offset(at(finger),1.4*(1-check),1.6*(1-check)-1.1*touch),.968,1.035)
  }else if(id===3){
    const offer=variant==='comfort' ? beat(.02,.14,.82,.98) : beat(.02,.14,.74,.96)
    const turn=beat(.238,.468,.573,.858)
    pivot(layers[0],L,at(L),(sit?-.109:-.039)+.012*lag)
    const E=offset(at(e),3.0*offer,-1.4*offer)
    pin(layers[1],R,e,at(R),E)
    pivot(layers[2],e,E,.022-.042*offer-.014*turn+.016*beat(.59,.68,.714,.83))
  }else if(id===4){
    const close=beat(.03,.16,.68,.92)
    const hold=beat(.16,.28,.48,.72)
    const A=offset(at(L),1.0*close,-1.8*close-.8*hold)
    const B=offset(at(R),-.8*close,-2.2*close-.8*hold)
    pin(layers[0],L,R,A,B)
  }else if(id===5){
    const tired=beat(.04,.22,.60,.82)
    const rub=rubStroke(u)
    const nod=beat(.308,.539,.588,.70)
    pivot(layers[0],R,at(R),(sit?.124:.051)-.021*tired+.014*nod)
    const E=offset(at(e),1.6*tired,-2.2*tired+4.2*nod)
    pin(layers[1],L,e,at(L),E)
    const target=offset(at(tip),-5.5*(1-tired)+4.5*rub,6.5*(1-tired)-3.4*rub)
    pin(layers[2],e,tip,E,target,.956,1.048)
  }else if(id===1 || id===6){
    // The elbow settles inward and the fingers gather a lock of hair.
    // The fingertips turn slightly down on each of the two breaths.
    const gather=beat(.03,.16,.74,.95)
    const reach=beat(.05,.20,.70,.94)
    const breath=id===1 ? -.55*beat(.17,.31,.456,.584)+.38*beat(.55,.63,.72,.84)
      : beat(.28,.397,.435,.524)+.49*beat(.475,.548,.573,.654)
    const E=offset(at(e),2.4*(1-gather)-.9*breath,1.1*(1-gather)-.85*breath)
    const F=offset(at(tip),2.8*(1-reach)-1.25*breath,-3.2*(1-reach)+1.55*breath)
    backSleeve(layers.slice(0,3))
    pin(layers[3],R,e,at(R),E)
    pin(layers[4],e,tip,E,F,.976,1.038)
  }else if(id===7){
    // Thumb behind, fingers in front. Both exposures follow the same
    // elbow as it takes the weight of the cheek, including through the nod.
    const gather=beat(.02,.14,.78,.96)
    const weight=beat(.15,.428,.711,.967)
    const nod=beat(.612,.709,.732,.838)
    const E=offset(at(e),(sit?2.5:0)+2.4*gather-2.0*weight-.9*nod,
      (sit?1.4:0)-2.2*gather+2.6*weight+1.4*nod)
    const F=offset(at(tip),-2.0*(1-gather)+.9*weight,2.0*(1-gather)-.9*nod)
    const shoulder=at(R)
    pin(layers[0],L,e,at(L),E)
    pin(layers[1],R,e,shoulder,E)
    pin(layers[2],e,tip,E,F,.965,1.032)
    pin(layers[3],R,e,shoulder,E)
  }else if(id===8){
    // A small outward lift from the elbow, then one restrained beat of
    // the index. Let the arm settle after the fingertip has returned.
    const open=beat(.03,.16,.70,.95)
    const lift=beat(.06,.20,.64,.90)
    const mark=beat(.268,.409,.421,.526)
    const settle=beat(.413,.521,.55,.696)
    const E=offset(at(e),3.2*open-2.0*mark-.8*settle,-1.2*open-1.1*mark+1.4*settle)
    backSleeve(layers.slice(0,3))
    const wrist=take.wrist!
    // Study 02 B uses local seconds before the pose easing (u). The extra
    // time for a chat response belongs to the hold, never to either swing.
    const length=durations[id],t=length*Math.min(1,Math.max(0,time))
    const pulse=(a:number,b:number,d:number)=>smooth((t-a)/(b-a))*(1-smooth((t-b)/(d-b)))
    const forearm=.076*(1-smooth(t/.133))-.025*pulse(.046,.14,.272)+.073*smooth((t-length+.17)/.17)
    const finger=.032*(1-smooth(t/.155))-.018*pulse(.08,.179,.292)+.025*smooth((t-length+.108)/.108)
    // Compose each rigid rotation once. The wrist follows the combined
    // elbow turn so the original fingers and sleeve keep their registration.
    const turn=.018-.022*lift-.018*mark+.008*settle+forearm
    const flick=.012*(1-lift)-.064*beat(.28,.39,.43,.53)+.020*beat(.44,.53,.57,.67)+finger
    pin(layers[3],R,e,at(R),E)
    pivot(layers[4],wrist,follow(e,E,wrist,turn),turn+flick)
    pivot(layers[5],e,E,turn)
  }
}
