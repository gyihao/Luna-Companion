// SPDX-License-Identifier: MPL-2.0
import type { Pose } from './behavior'

// Only the paper and covers move about the stationary binding. The two
// approved hands and exposed coat are paint layers registered to the body.
export type CloseLayers = Record<'jacket' | 'palm' | 'hand', {
  x: number; y: number; width: number; height: number; src: string; draw: [number, number]
}>
type Closing = NonNullable<Pose['folioClose']>

export async function loadFolio(layers: CloseLayers) {
  async function decode(layer: CloseLayers['hand']) {
    const image = new Image()
    image.src = layer.src
    await image.decode()
    if (image.naturalWidth !== layer.width || image.naturalHeight !== layer.height)
      throw Error('托本手或外套修复层尺寸不符')
    return (c: Paint) => c.drawImage(image, layer.x, layer.y, ...layer.draw)
  }
  const [jacket,palm,hand] = await Promise.all([decode(layers.jacket),decode(layers.palm),decode(layers.hand)])
  // The whole moving object casts a single shadow. Keep this surface separate
  // so the paper can pass behind the fingers without doubling the outline.
  const cell = document.createElement('canvas')
  cell.width = 362
  cell.height = 266
  const c = cell.getContext('2d')!
  c.lineCap = c.lineJoin = 'round'
  return {
    jacket,
    paint(destination: Paint, {close,grip,wrist}: Closing) {
      c.clearRect(0,0,cell.width,cell.height)
      c.save()
      c.translate(652-380,785-560)
      c.rotate(wrist)
      c.translate(-652,-785)
      c.save()
      c.translate(429,641)
      notebook(c,close)
      c.restore()
      if (grip) {
        c.imageSmoothingQuality = 'high'
        c.shadowColor = 'rgba(78,29,35,.26)'
        c.shadowBlur = 2.6
        c.shadowOffsetY = 1.2
        hand(c)
      } else {
        // As both covers rise, let the whole open palm follow the lower
        // edge by at most five degrees. The fingers stay on one cel.
        c.translate(645,782)
        c.rotate(close*.17)
        c.translate(-645,-782)
        palm(c)
      }
      c.restore()
      destination.save()
      const a = Math.min(1,close/.34)
      destination.shadowColor = 'rgba(78,31,40,' + (.21*a*a*(3-2*a)) + ')'
      destination.shadowOffsetX = 1.5
      destination.shadowOffsetY = 3
      destination.shadowBlur = 7
      destination.drawImage(cell,380,560)
      destination.restore()
    },
  }
}

// Registered paper geometry from CLOSE-07. Distances below are local to
// the original open folio at (429,641), in the 1086 x 1448 master.
type Paint = CanvasRenderingContext2D
type Point = [number,number]
const between = (a:number,b:number,t:number) => a+(b-a)*t
function gradient(c:Paint,x:number,y:number,u:number,v:number,...inks:string[]) {
  const g=c.createLinearGradient(x,y,u,v)
  inks.forEach((ink,i)=>g.addColorStop(i/(inks.length-1),ink))
  return g
}

// A cover has separate top and bottom corners and a slight curl along the
// top. Copper rules follow the leather, while the paper slides just inside.
function leaf(c:Paint, a:Point,b:Point,d:Point,e:Point, curl:number, rear:boolean) {
  const project=(u:number,v:number):Point=>[
    between(between(a[0],b[0],u),between(d[0],e[0],u),v),
    between(between(a[1],b[1],u),between(d[1],e[1],u),v)-curl*4*u*(1-u)*(1-v),
  ]
  const box=(l:number,r:number,t:number,s:number)=>{
    const path=new Path2D()
    const [x,y]=project((l+r)/2,t)
    path.moveTo(...project(l,t))
    path.quadraticCurveTo(x,y-curl*(r-l)**2*(1-t),...project(r,t))
    path.lineTo(...project(r,s))
    path.lineTo(...project(l,s))
    path.closePath()
    return path
  }
  const shell=box(0,1,0,1)
  c.fillStyle=gradient(c,...b,...d,'#8a4351','#924957','#7d3d49','#773b47','#693441')
  c.fill(shell)
  c.strokeStyle='#582734'; c.lineWidth=1.45;c.stroke(shell)
  c.save()
  c.clip(shell)
  c.fillStyle=gradient(c,...a,...project(.16,0),'#48152888','#52223100')
  c.fill(shell)
  const rim=box(.072,.923,.083,.927)
  c.strokeStyle=gradient(c,...b,...d,'#e2b891','#cb9373','#b97c5f','#73353d')
  c.lineWidth=rear?1.2:1.43;c.stroke(rim)
  c.strokeStyle='#fff2c83d'; c.lineWidth=.55; c.stroke(box(.073,.92,.087,.922))
  c.fillStyle=gradient(c,...a,...d,'#fba69e6a','#efa28144','#efa28108')
  c.fill(box(.003,1,.014,.031))
  c.fillStyle='#53152567'
  c.fill(box(.016,.034,.012,.997))
  c.restore()
}

type Tint = string | CanvasGradient
function brush(c:Paint){
  return (path:string,fill?:Tint,edge?:Tint,width=1.1)=>{
    const p=new Path2D(path)
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(edge){c.strokeStyle=edge;c.lineWidth=width;c.stroke(p)}
  }
}

const mix=(a:Point,b:Point,k:number):Point=>[between(a[0],b[0],k),between(a[1],b[1],k)]
const move=(a:Point,x:number,y:number):Point=>[a[0]+x,a[1]+y]
const str=([x,y]:Point)=>`${x} ${y}`

// The two ends of the original binding stay at (139,55) and (139,128).
// Only the free edges follow arcs. As the boards stand up the paper blocks
// hide the far end, leaving the rounded lower cap visible on the palm.
function notebook(c:Paint,t:number){
  const p=brush(c)
  const angle=Math.PI*t/2
  const up=Math.sin(angle), spread=Math.cos(angle)**1.36
  const arc=(open:number,closed:number)=>between(open,closed,1-spread)
  const lift=(start:number,end:number,left:boolean)=>between(start,end,left?.8*up+.2*t:up*up)
  const x=139, far=55, low=128
  const edge='#582335', gold='#e2b381'
  // Keep the bookmark fixed in the binding until hand and book turn together.
  p('M135 121 L140 121 L139 167 L134 167Z','#8c3541','#59242e',.8)
  const front=between(57,112,up*up)
  const half=between(5,17,up*up)
  const bend=11.6*spread
  const back:Point=[x,far]
  const gutter:Point=[x,front-between(3,7,up)]
  const boards=[-1,1].map(s=>{
    const left=s<0
    const root:Point=[x+s*half,front]
    const palm:Point=[x+s*half,low]
    const corner:Point=[arc(left?1.7:266,x+17*s),lift(left?46:8,-7,left)]
    const heel:Point=[arc(left?30:242,x+17*s),lift(left?118:91,-7,left)]
    const cap:Point=[corner[0]-12*(1-spread),lift(left?46:8,-31,left)]
    const page:Point=[corner[0]-s*between(21,17,up),corner[1]-between(left?13:7,-1,up)]
    const inner:Point=[page[0]-12*(1-spread),cap[1]+page[1]-corner[1]]
    return {s,left,root,palm,corner,heel,cap,page,inner}
  })
  for(const {left,root,palm,corner,heel,cap,page,inner} of boards){
    // The ruled spread reveals itself between the converging page stacks.
    p(`M${str(back)} L${str(inner)} L${str(page)} L${str(gutter)}Z`,
      gradient(c,...back,...page,'#d3b59f','#f6e8d6','#fffaee','#e7d2bc'),'#a57e71',.9)
    for(const f of [.24,.5,.76]){
      const a=mix(back,gutter,f), b=mix(inner,page,f)
      p(`M${str(mix(a,b,.2))} L${str(mix(a,b,.87))}`,undefined,'#ad7e6947',.7)
    }
    // The left leather board can only show its outside once its back
    // corner has passed behind the cut edge. Keep the inner V ivory.
    const dx=cap[0]-corner[0], dy=cap[1]-corner[1]
    const visible=(corner[0]-root[0])*dy-(corner[1]-root[1])*dx
    if(left&&visible<0){
      const rear=move(root,dx,dy)
      p(`M${str(cap)} L${str(corner)} L${str(root)} L${str(rear)}Z`,
        gradient(c,...cap,...root,'#94414e','#8b414f','#763640','#5e2937'),edge,.98)
      const a=mix(cap,corner,.17), b=mix(rear,root,.17)
      p(`M${str(mix(corner,root,.087))} L${str(mix(a,b,.087))} L${str(mix(a,b,.92))}`,undefined,gold,.96)
    }
    if(spread>.002)leaf(c,root,corner,palm,heel,bend*.5,!left)
  }
  // Upper edge of each leaf, with fine paper strata, behind the front rims.
  for(const {corner,cap,page,inner} of boards){
    p(`M${str(corner)} L${str(cap)} L${str(inner)} L${str(page)}Z`,
      gradient(c,...inner,...corner,'#e0c4ac','#fff8e9','#f4dfc7'),'#ac8774',.78)
    for(const f of [.21,.42,.65,.8])
      p(`M${str(mix(corner,page,f))} L${str(mix(cap,inner,f))}`,undefined,f===.65?'#fffaf4':'#aa74544d',.7)
    p(`M${str(cap)} L${str(corner)}`,undefined,edge,1.25+1.9*up)
  }
  const [l,r]=boards
  const leather=gradient(c,x-half,front,x+half,front,'#4f1828','#893441','#ab5055','#853140','#4c1928')
  p(`M${str(l.root)} L${str(gutter)} L${str(r.root)} L${x+half} ${low-7}
    Q139 ${low+6} ${x-half} ${low-7}Z`,leather,edge,1.23)
  p(`M${str(l.root)} L${str(gutter)} L${str(r.root)} Q139 ${front-4} ${str(l.root)}Z`,'#d3b599')
  for(const {s,left,root,corner,page} of boards){
    const rim=move(mix(root,corner,.5),0,-bend)
    const crest=move(mix(gutter,page,.5),-s*(left?27:21)*spread,-(left?21:16)*spread)
    const shape=`M${str(root)} Q${str(rim)} ${str(corner)} L${str(page)} Q${str(crest)} ${str(gutter)}Z`
    p(shape,gradient(c,...page,...root,'#f5e6d3','#fffaf0','#fbefdf','#f6e9d8','#d6b99f'),'#ad8d78',.87)
    c.save()
    c.clip(new Path2D(shape))
    for(const f of [.15,.28,.41,.58,.78,.9]){
      const a=mix(root,gutter,f), b=mix(corner,page,f)
      const mid=move(mix(rim,crest,f),-s*up*Math.sin(14*f)*.8,-spread*Math.sin(14*f)*.8)
      p(`M${str(a)} Q${str(mid)} ${str(b)}`,undefined,f===.28||f===.78?'#fffef9':'#a06b4c4e',.78)
    }
    c.restore()
    const lip=`M${str(root)} Q${str(rim)} ${str(corner)}`
    p(lip,undefined,edge,1.4+3*up)
    p(lip,undefined,'#994354',.8+1.7*up)
    const rule=(a:Point)=>str(move(a,-s*up*.9,-spread*.9))
    p(`M${rule(root)} Q${rule(rim)} ${rule(corner)}`,undefined,gold,.7*up+.01)
  }
}
