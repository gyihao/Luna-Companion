// SPDX-License-Identifier: MPL-2.0
import { Face, type FaceAsymmetry } from '../face'
import type { Pose } from '../behavior'
import type { ExpressionPatches } from '../expressions'
import { variantAsymmetry } from './variants'

const curve=(t:number)=>{
  const v=Math.min(1,Math.max(0,t))
  return v*v*(3-2*v)
}
const safe=(v:number)=>Math.max(-1,Math.min(1,v))

// Single-Face asymmetry driver: passes per-side brow/eyelid tension and
// mouth tilt/squeeze directly into Face, eliminating dual-Face rasterization
// while preserving exact per-side expression nuance and cache invalidation.
export class Details {
  private face:Face
  readonly canvas:HTMLCanvasElement
  constructor(image:HTMLImageElement, patches?: ExpressionPatches) {
    this.face=new Face(image, patches)
    this.canvas=this.face.canvas
  }
  setPatches(patches?: ExpressionPatches) {
    this.face.setPatches(patches)
  }
  paintTea(p:Pose,lid:Pose) {
    return this.face.paint(p,lid.gazeX,lid.gazeY)
  }
  paint(id:number,u:number,p:Pose,lid:Pose,closed?:FaceAsymmetry['closed']) {
    const hold=curve((u-.08)/.21)*curve((.915-u)/.276)
    const custom=variantAsymmetry(p.variant,hold,p)
    if(custom) return this.face.paint(p,lid.gazeX,lid.gazeY,custom)
    const glance=curve((u-.54)/.12)*curve((.86-u)/.128)
    const point=curve((u-.142)/.109)*curve((.66-u)/.17)
    const arch=hold*[.24,.08,.43,-.135,.20,-.08,.015,-.13,0][id]+
      (id===1?.165*glance:id===8?.812*point:0)
    const tension=hold*[.095,-.04,-.105,.046,.13,-.065,.02,.054,-.137][id]*(1-p.blink)
    const caution=id===3?hold*.09:0
    const narrowed=id===4?.08*hold:0
    const baseDrowsy=p.drowsiness??0
    const angle=[.009,.038,.028,.012,.032,.018,.012,.044,.004][id]*hold
      - (p.features?.curl??0)*(id===4?.028:.006)
    const squeeze=1-[0,.01,.022,.055,.016,.16,.011,.027,.01][id]*hold
    return this.face.paint(p,lid.gazeX,lid.gazeY,{
      browL:safe(p.brow+arch+caution),
      browR:safe(p.brow-arch+caution),
      drowsyL:Math.max(0,Math.min(1.3,baseDrowsy+tension+narrowed)),
      drowsyR:Math.max(0,Math.min(1.3,baseDrowsy-tension+narrowed)),
      mouthAngle:angle,
      mouthSqueeze:squeeze,
      closed,
    })
  }
}
