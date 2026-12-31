// SPDX-License-Identifier: MPL-2.0
import { H, W, type PortraitLayer, type StandingLayer } from './portrait'
import type { Pose } from './behavior'
import type { RaiseKind } from './raise-pen'
import { loadFolio, type CloseLayers } from './folio-art'
import { musicHeadHeight, replaceHead } from './music-art'

interface Registration {
  head: 'idle' | 'pose'
  seam: [number, number]
  offset: [number, number]
  face: [number, number]
}

const original: Registration = { head: 'idle', seam: [378, 418], offset: [0, 0], face: [0, 0] }

type Tile = { src: string; x: number; y: number; width: number; height: number }
type Joint = [number, number]

export interface Sheet {
  version: 1
  id: string
  width: number
  height: number
  sourceSha256: string
  layers: { id: string; name: string; src: string; x: number; y: number; width: number; height: number }[]
  registration?: Registration
  raise?: { base: Tile; elbow: Joint } & Record<RaiseKind, Tile & { tip: Joint; grip: Joint }>
  close?: CloseLayers
  music?: { M01: string; M02: string; draw?: string }
  reactions?: import('./reactions/performance').ReactionSheet
  effects?: import('./effects').EffectsManifest
  asahi?: import('./asahi').AsahiManifest
  expressions?: import('./expressions').ExpressionsManifest
  standing?: { src: string; width: number; height: number; cutY: number; feather?: number }
  seated?: { width:number; height:number; rest:string; hold:string
    registration:{drop:number; join:number; floor:number}; back?:Tile }
  cross?: Sheet['seated']
}

function surface(height = H) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = height
  return canvas.getContext('2d', { willReadFrequently: true })!
}

function alphaOf(c: CanvasRenderingContext2D) {
  const { width, height } = c.canvas
  const pixels = c.getImageData(0, 0, width, height).data
  const alpha = new Uint8Array(width * height)
  for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3]
  return alpha
}

/** Match only the broad colour difference. A local mean keeps narrow ink
 * lines on the standing art sharp even when the upper line is a pixel away.
 * Neither the outline nor the opacity of the lower art is interpolated. */
function matchJoin(strip: CanvasRenderingContext2D, rows: number, cutY: number,
                   upper: HTMLImageElement | HTMLCanvasElement) {
  const patch = surface(rows)
  patch.drawImage(upper, 0, -cutY)
  const top = patch.getImageData(0, 0, W, rows).data
  const result = strip.getImageData(0, 0, W, rows)
  const base = result.data
  const original = base.slice()
  for (let y = 0; y < rows - 1; y++) {
    const t = y / (rows - 1)
    const weight = 1 - t * t * (3 - 2 * t)
    for (let x = 0; x < W; x++) {
      const i = 4 * (y * W + x)
      if (original[i + 3] < 248 || top[i + 3] < 248) continue
      let r = 0, g = 0, b = 0, n = 0
      for (let u = Math.max(x - 4, 0); u <= Math.min(x + 4, W - 1); u++) {
        const k = 4 * (y * W + u)
        if (original[k + 3] < 248 || top[k + 3] < 248) continue
        r += top[k] - original[k]
        g += top[k + 1] - original[k + 1]
        b += top[k + 2] - original[k + 2]
        n++
      }
      base[i] += weight * r / n
      base[i + 1] += weight * g / n
      base[i + 2] += weight * b / n
    }
  }
  return result
}

/** Decode only on first use. The two poses share one mask and one texture.
 * An optional extra band appended below the image holds the second join. */
export async function loadStanding(art: NonNullable<Sheet['standing']>, idle?: HTMLImageElement,
                                   plate?: PortraitLayer): Promise<StandingLayer> {
  const { width, height, cutY, feather = 0 } = art
  if (width !== W || !Number.isInteger(height) || height <= H || height > 4096 ||
      !Number.isInteger(cutY) || cutY <= 0 || cutY > H || !Number.isInteger(feather) ||
      feather < 0 || feather + cutY > H || (feather > 0 && !idle))
    throw Error('全身原画尺寸或接线无效')
  const image = new Image()
  image.src = art.src
  await image.decode()
  if (image.naturalWidth !== width || image.naturalHeight !== height - cutY)
    throw Error('全身原画与接线清单尺寸不符')
  const c = surface(height - cutY + feather)
  c.drawImage(image, 0, 0)
  const alpha = alphaOf(c).subarray(0, W * (height - cutY))
  if (feather && idle) {
    const held = matchJoin(c, feather, cutY, plate?.canvas ?? idle)
    const rest = matchJoin(c, feather, cutY, idle)
    c.putImageData(rest, 0, 0)
    c.putImageData(held, 0, height - cutY)
    return { image: c.canvas, width, height, cutY, alpha, feather }
  }
  c.canvas.width = c.canvas.height = 1
  return { image, width, height, cutY, alpha, feather }
}

// The upper pose and face stay live. The visible wrist and the hand hidden
// behind the book have different silhouettes, so each lower plate owns a mask.
export async function loadSeated(art: NonNullable<Sheet['seated']>): Promise<StandingLayer> {
  const {width,height,registration:{drop,join,floor}} = art
  const cutY = drop+join
  if (width!==W || height!==2240 || ![drop,join,floor].every(Number.isInteger) ||
      drop<1 || join<1 || join>H || cutY>=floor || floor>=height)
    throw Error('坐姿画布或接线无效')
  async function decode(url:string) {
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth!==width || image.naturalHeight!==height-cutY)
      throw Error('坐姿原画与清单尺寸不符')
    const c=surface(height-cutY)
    c.drawImage(image,0,0)
    const alpha=alphaOf(c)
    const compact=c.canvas
    compact.width=width/2
    compact.height=Math.round((height-cutY)/2)
    c.imageSmoothingQuality='high'
    c.drawImage(image,0,0,compact.width,compact.height)
    return {image,alpha,compact}
  }
  async function decodeBack(tile: Tile) {
    const image = new Image()
    image.src = tile.src
    await image.decode()
    if (image.naturalWidth !== tile.width || image.naturalHeight !== tile.height)
      throw Error('坐姿椅背原画与清单尺寸不符')
    const el = document.createElement('canvas')
    el.width = tile.width
    el.height = tile.height
    const c = el.getContext('2d', { willReadFrequently: true })!
    c.drawImage(image, 0, 0)
    const alpha = alphaOf(c)
    el.width = Math.max(1, Math.round(tile.width / 2))
    el.height = Math.max(1, Math.round(tile.height / 2))
    c.imageSmoothingQuality = 'high'
    c.drawImage(image, 0, 0, el.width, el.height)
    return { image, alpha, compact: el, x: tile.x, y: tile.y, width: tile.width, height: tile.height }
  }
  const [rest, book, back] = await Promise.all([
    decode(art.rest), decode(art.hold), art.back ? decodeBack(art.back) : Promise.resolve(undefined),
  ])
  return {...rest,width,height,cutY,drop,book,back,feather:0}
}

type Pen = { image: HTMLImageElement; x: number; y: number }
const nibLayers = new WeakMap<HTMLCanvasElement,Pen>()
const folioLayers = new WeakMap<HTMLCanvasElement,Pen>()
const patLayers = new WeakMap<HTMLCanvasElement, Record<'base' | 'support' | 'folio', Pen>>()
const liftLayers = new WeakMap<HTMLCanvasElement, ReturnType<typeof liftSource>>()
const closeLayers = new WeakMap<HTMLCanvasElement, ReturnType<typeof closeSource>>()

function closeSource(layers: CloseLayers) {
  let loading: Promise<void> | undefined
  let art: Awaited<ReturnType<typeof loadFolio>> | undefined
  return {
    prepare: () => loading ??= loadFolio(layers).then(
      loaded => { art = loaded }, () => { /* Keep the quick wrist turn on a missing layer. */ }),
    get art() { return art },
  }
}

// Desktop work may never start. Decode the three optional crops once, only
// when an external task arrives. A missing crop leaves ordinary reading intact.
function liftSource(art: NonNullable<Sheet['raise']>) {
  let loading: Promise<void> | undefined
  let tiles: { base: Pen; arms: Record<RaiseKind, Pen> } | undefined
  async function decode({src,x,y,width,height}: Tile) {
    const image = new Image()
    image.src = src
    await image.decode()
    if (image.naturalWidth !== width || image.naturalHeight !== height) throw Error('举笔图层尺寸不符')
    return { image, x, y }
  }
  return {
    prepare: () => loading ??= Promise.all([decode(art.base), decode(art.think), decode(art.direct)]).then(
      ([base, think, direct]) => { tiles = { base, arms: { think, direct } } },
      () => { /* Optional gesture unavailable. */ }),
    get ready() { return !!tiles },
    create: (c: CanvasRenderingContext2D) => tiles && raisePatch(c, tiles.base, tiles.arms, art.elbow),
  }
}

/** Composite once at original resolution. Cropped PNGs retain their KRA offsets. */
export async function loadSheet(art: Sheet, deferLift = false) {
  if (art.version !== 1 || art.width !== W || art.height !== H || !art.layers.length)
    throw Error('原画画布或图层清单无效')
  const images = await Promise.all(art.layers.map(async layer => {
    const image = new Image()
    image.src = layer.src
    await image.decode()
    if (image.naturalWidth !== layer.width || image.naturalHeight !== layer.height ||
        layer.x < 0 || layer.y < 0 || layer.x + layer.width > W || layer.y + layer.height > H)
      throw Error('检查原稿尺寸和偏移量 ' + layer.id)
    return image
  }))
  const c = surface()
  art.layers.forEach(({ x, y }, index) => c.drawImage(images[index], x, y))
  const index = art.layers.findIndex(layer => layer.id === 'pen')
  if (art.id === 'thinking-hold' && index >= 0) {
    const { x, y, width, height } = art.layers[index]
    // A redesigned hand needs new joint registration. A mismatched crop
    // may not borrow these anchors or paint across a transparent edge.
    if (x === 377 && y === 550 && width === 125 && height === 162) {
      nibLayers.set(c.canvas, { image:images[index], x, y })
      if (art.raise) {
        const lift = liftSource(art.raise)
        liftLayers.set(c.canvas, lift)
        if (!deferLift) await lift.prepare()
      }
      const i = art.layers.findIndex(item => item.id === 'folio')
      const book = art.layers[i]
      if (book?.x === 429 && book.y === 641 && book.width === 268 && book.height === 168) {
        folioLayers.set(c.canvas, { image: images[i], x: book.x, y: book.y })
        if (art.close) {
          const close = closeSource(art.close)
          closeLayers.set(c.canvas, close)
          if (!deferLift) await close.prepare()
        }
      }
    }
    if (art.asahi?.pat) {
      const layer = (id: string) => {
        const i = art.layers.findIndex(item => item.id === id)
        const { x, y } = art.layers[i]
        return { image: images[i], x, y }
      }
      patLayers.set(c.canvas, { base: layer('base'), support: layer('support'), folio: layer('folio') })
    }
  }
  return c.canvas
}

// The six layers only contain visible paint. Use the matching unoccluded
// jacket from Idle 02 under the pen, restricted to the original hand cutout.
function behindHand(image: ImageData, mask: Uint8ClampedArray, coat: ImageData, folio = false) {
  const { width, data } = image
  // The red page edge needs its antialiased fringe removed as well. Keep
  // the smaller one-pixel margin of the registered book study.
  const margin = folio ? 1 : 2, threshold = folio ? 8 : 20, passes = folio ? 16 : 20
  const covered = new Uint8Array(mask.length/4)
  const pixels: number[] = []
  for (let i=0;i<mask.length/4;i++) {
    if (mask[4*i+3]<threshold) continue
    for (let v=-margin;v<=margin;v++) for (let u=-margin;u<=margin;u++) {
      const j=4*(i+v*width+u)
      if (covered[j/4]) continue
      covered[j/4]=1
      pixels.push(j)
      data[j]=coat.data[j];data[j+1]=coat.data[j+1];data[j+2]=coat.data[j+2]
    }
  }
  // Equalise the two paintings' slightly different shadows within the
  // hidden margin once. Never soften the moving fingers, nib or book edge.
  const stride = 4*width
  for (let pass=0;pass<passes;pass++) for (const j of pixels) for (let k=j;k<j+3;k++)
    data[k]=(data[k-4]+data[k+4]+data[k-stride]+data[k+stride])*.25
  if (folio) for (let i=0;i<covered.length;i++) data[4*i+3]=covered[i]*255
  return image
}

function handPatch(base: CanvasRenderingContext2D, pen: Pen, idle: HTMLImageElement) {
  const x = 344, y = 528, w = 192, h = 200
  const tile = () => {
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    return c.getContext('2d',{willReadFrequently:true})!
  }
  const rest = tile(), coat = tile(), patch = tile(), moving = tile()
  rest.drawImage(base.canvas,-x,-y)
  moving.drawImage(pen.image,pen.x-x,pen.y-y)
  coat.drawImage(idle,1-x,-y)
  const mask = moving.getImageData(0,0,w,h).data
  coat.putImageData(behindHand(rest.getImageData(0,0,w,h),mask,coat.getImageData(0,0,w,h)),0,0)
  let lastX=0,lastY=0,angle=0,shift=0
  function drawPen(c: CanvasRenderingContext2D, left: number, top: number) {
    c.save()
    c.translate(397-left+shift,685-top)
    c.rotate(angle)
    c.drawImage(pen.image,pen.x-397,pen.y-685)
    c.restore()
  }
  return {
    x, y, canvas:patch.canvas,
    get moved() { return !!(lastX || lastY) },
    // Only the high lift of the closing gesture puts the tail outside the
    // original 192 x 200 writing patch. Extend it on the same wrist pivot.
    extend(c: CanvasRenderingContext2D, left: number, top: number) {
      if (lastY >= -20) return
      c.save()
      c.beginPath()
      c.rect(0,y-top,x-left,660-y)
      c.clip()
      drawPen(c,left,top)
      c.restore()
    },
    tailAt(px: number, py: number) {
      if (lastY >= -20 || px >= x || px < 300 || py < y || py >= 660) return 0
      const a=px-397-shift, b=py-685, cos=Math.cos(angle), sin=Math.sin(angle)
      const u=Math.floor(397-x + a*cos + b*sin), v=Math.floor(685-y + b*cos - a*sin)
      return u>=0 && v>=0 && u<w && v<h ? mask[4*(v*w+u)+3] : 0
    },
    paint(note?: Pose['writing']) {
      const dx = note?.x ?? 0, dy = note?.y ?? 0
      if (dx === lastX && dy === lastY) return false
      lastX=dx; lastY=dy
      patch.clearRect(0,0,w,h)
      if (!dx && !dy) patch.drawImage(rest.canvas,0,0)
      else {
        patch.drawImage(coat.canvas,0,0)
        // Rotate the original fingers and pen together about the wrist.
        // Solve for the tip height on the shallow foreshortened page.
        const vx=103,vy=-20,r=Math.hypot(vx,vy)
        angle=Math.asin((vy+dy)/r)-Math.atan2(vy,vx)
        shift=dx+vx-(vx*Math.cos(angle)-vy*Math.sin(angle))
        moving.clearRect(0,0,w,h)
        drawPen(moving,x,y)
        // The palm and nib stay rigid. The wrist disappears into the
        // original lace opening, which must remain sewn to its sleeve.
        const split=447-x, wrist=660-y, cuff=700-y
        const area = (left:number,top:number,width:number,height:number) =>
          patch.drawImage(moving.canvas,left,top,width,height,left,top,width,height)
        area(split,0,w-split,h)
        area(0,0,split,wrist)
        for (let row=wrist;row<cuff;row++) {
          const t=(row-wrist)/(cuff-wrist), k=t*t*(3-2*t)
          const back = k * (Math.sin(angle)*(row+y-685) - shift)
          patch.drawImage(moving.canvas,0,row,split,1,back,row,split,1)
        }
        patch.drawImage(rest.canvas,0,cuff,split,h-cuff,0,cuff,split,h-cuff)
        const distance=Math.hypot(dx,dy)
        if (distance<1) {
          patch.globalAlpha=1-distance
          patch.drawImage(rest.canvas,0,0)
          patch.globalAlpha=1
        }
      }
      base.clearRect(x,y,w,h)
      base.drawImage(patch.canvas,x,y)
      return true
    },
  }
}

// The pen and folio overlap. Rebuild their shared crop from the pristine
// plate and the current nib, never from a previous rotated book. Its even
// dimensions support the half-size texture and stop above the seated seam.
function folioPatch(base: CanvasRenderingContext2D, source: HTMLCanvasElement, art: Pen, idle: HTMLImageElement,
                    layers?: ReturnType<typeof closeSource>) {
  const x = 344, y = 528, w = 384, h = 302
  function tile(width = w, height = h) {
    const c = document.createElement('canvas')
    c.width = width; c.height = height
    return c.getContext('2d', { willReadFrequently: true })!
  }
  const coat = tile(), patch = tile()
  patch.drawImage(art.image, art.x - x, art.y - y)
  const mask = patch.getImageData(0, 0, w, h).data
  patch.clearRect(0, 0, w, h)
  patch.drawImage(source, -x, -y)
  coat.drawImage(idle, 1 - x, -y)
  coat.putImageData(behindHand(patch.getImageData(0, 0, w, h), mask, coat.getImageData(0, 0, w, h), true), 0, 0)
  let previous = 0
  let last: Pose['folioClose']
  let wide: CanvasRenderingContext2D | undefined
  let seam: CanvasRenderingContext2D | undefined
  return {
    get closing() { return !!last },
    reset() { previous = 0; last = undefined },
    paint(angle: number, hand: ReturnType<typeof handPatch> | undefined, penChanged: boolean,
          pose?: Pose['folioClose']) {
      const ink = layers?.art
      const closing = ink && pose
      if (previous === angle && last?.close === closing?.close && last?.grip === closing?.grip &&
          last?.wrist === closing?.wrist && ((!angle && !closing) || !penChanged)) return
      // Include the pen tail on the very first frame back as well, otherwise
      // the half-size texture can keep ink to the left of the normal crop.
      const larger = closing || last
      const dest = larger ? wide ??= tile(440,310) : patch
      const left = larger ? 300 : x, top = larger ? 520 : y
      const {width,height} = dest.canvas
      previous = angle
      last = closing
      dest.clearRect(0, 0, width, height)
      dest.drawImage(source, -left, -top)
      if (hand?.moved) {
        dest.clearRect(x-left, y-top, hand.canvas.width, hand.canvas.height)
        dest.drawImage(hand.canvas, x-left, y-top)
        if (closing) hand.extend(dest,left,top)
      }
      if (angle || closing?.close) {
        // Capture the current, raised pen before the cover turns. The still
        // from the source sheet has its nib on the page and would show twice.
        const blend = closing && closing.close < .022 ? seam ??= tile(305,220) : undefined
        if (blend) {
          blend.clearRect(0,0,305,220)
          blend.drawImage(dest.canvas,410-left,606-top,305,220,0,0,305,220)
        }
        dest.save()
        dest.translate(-left,-top)
        if (ink) ink.jacket(dest)
        else dest.drawImage(coat.canvas,x,y)
        if (closing && ink) {
          ink.paint(dest,closing)
          // Soften only the opening seam where the two bindings coincide.
          if (blend) {
            const f = closing.close / .022
            dest.globalAlpha = 1 - f*f*(3-2*f)
            dest.drawImage(blend.canvas,410,606)
          }
        } else {
          dest.restore()
          dest.save()
          dest.translate(652-left,785-top)
          dest.rotate(angle)
          dest.drawImage(art.image, art.x-652, art.y-785)
        }
        dest.restore()
      }
      base.clearRect(left, top, width, height)
      base.drawImage(dest.canvas, left, top)
      return { x:left, y:top, canvas:dest.canvas }
    },
  }
}

// Capture the registered head/hair and the original sleeve at rest. Replace
// the entire repaired rectangle (including transparency), then turn only the
// painted foreground around its elbow. No change reaches the y=831 seam.
function raisePatch(body: CanvasRenderingContext2D, base: Pen, arms: Record<RaiseKind, Pen>, [ex, ey]: Joint) {
  const x = 248, y = 218, w = 288, h = 612
  function tile(width = w, height = h) {
    const el = document.createElement('canvas')
    el.width = width; el.height = height
    return el.getContext('2d')!
  }
  const rest = tile(), clean = tile(), turned = tile()
  rest.drawImage(body.canvas, -x, -y)
  clean.drawImage(rest.canvas, 0, 0)
  clean.clearRect(base.x-x, base.y-y, base.image.width, base.image.height)
  clean.drawImage(base.image, base.x-x, base.y-y)
  const under = alphaOf(clean)
  function prepare(part: Pen) {
    const sleeve = tile(part.image.width, part.image.height)
    sleeve.drawImage(part.image, 0, 0)
    return { ...part, ink: alphaOf(sleeve) }
  }
  const images = { think: prepare(arms.think), direct: prepare(arms.direct) }
  let arm = images.think
  let angle: number | undefined
  function stamp(source: HTMLCanvasElement) {
    body.clearRect(x,y,w,h)
    body.drawImage(source,x,y)
  }
  function handAt(px: number, py: number) {
    if (angle === undefined) return 0
    const cs = Math.cos(angle), sn = Math.sin(angle)
    const u = Math.floor(ex - arm.x + (px-ex)*cs + (py-ey)*sn)
    const v = Math.floor(ey - arm.y + (py-ey)*cs - (px-ex)*sn)
    return u>=0 && v>=0 && u<arm.image.width && v<arm.image.height ? arm.ink[v*arm.image.width+u] : 0
  }
  return {
    x, y, canvas: turned.canvas, handAt,
    get active() { return angle !== undefined },
    alphaAt(px: number, py: number) {
      if (angle === undefined || px<x || px>=x+w || py<y || py>=y+h) return
      return Math.max(handAt(px,py), under[(Math.floor(py)-y)*w+Math.floor(px)-x])
    },
    paint(kind: RaiseKind, next: number) {
      if (arm === images[kind] && angle === next) return false
      arm = images[kind]
      angle = next
      turned.clearRect(0,0,w,h)
      turned.drawImage(clean.canvas,0,0)
      turned.save()
      turned.translate(ex-x, ey-y)
      turned.rotate(angle)
      turned.drawImage(arm.image, arm.x-ex, arm.y-ey)
      turned.restore()
      stamp(turned.canvas)
      return true
    },
    restore() {
      stamp(rest.canvas)
      angle = undefined
    },
  }
}

/** Register both poses to the same head, fringe and ribbons. The handoff is
 * a fixed strip below the jaw, not a time-varying dissolve between bodies.
 * Keep the untouched paint composite separately for the source toggle. */
export function holdLayer(source: HTMLCanvasElement, idle: HTMLImageElement, switchable = false,
                          registration: Registration = original): PortraitLayer {
  const { head, seam, offset, face } = registration
  if ((head !== 'idle' && head !== 'pose') || ![seam, offset, face].every(pair =>
    Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)) ||
    seam[0] < 0 || seam[0] >= seam[1] || seam[1] > H)
    throw Error('持本原画的头部或脸部对位配置无效')
  const c = surface()
  c.drawImage(source, 0, 0)
  if (head === 'idle') {
    const crown = surface()
    const feather = c.createLinearGradient(0, seam[0], 0, seam[1])
    feather.addColorStop(0, 'transparent')
    feather.addColorStop(1, 'black')
    crown.drawImage(idle, ...offset)
    crown.globalCompositeOperation = 'destination-out'
    crown.fillStyle = feather
    crown.fillRect(0, 0, W, H)
    c.globalCompositeOperation = 'destination-in'
    c.fillStyle = feather
    c.fillRect(0, 0, W, H)
    c.globalCompositeOperation = 'lighter'
    c.drawImage(crown.canvas, 0, 0)
    c.globalCompositeOperation = 'source-over'
  }
  const alpha = alphaOf(c)
  let visible = !switchable
  const pen = switchable && nibLayers.get(source)
  let patch: ReturnType<typeof handPatch> | undefined
  const book = switchable && folioLayers.get(source)
  const close = switchable ? closeLayers.get(source) : undefined
  const folio = book ? folioPatch(c, source, book, idle, close) : undefined
  const parts = switchable && patLayers.get(source)
  const lift = switchable ? liftLayers.get(source) : undefined
  let raised: ReturnType<typeof raisePatch> | undefined
  let originalHead: CanvasRenderingContext2D | undefined
  // The head registration ends at y=418. Everything changed by this temporary
  // pose fits below it and above the seated seam. The helper is never in this
  // crop. Its shoes and the foreground are drawn on the full stage instead.
  const x = 300, y = 440, w = 512, h = 390
  const elbow = 288
  let pat: { clean: HTMLCanvasElement; returning: CanvasRenderingContext2D; cleanMask: Uint8Array
    mask: Uint8Array; stroke: number; flex(slope: number): void } | undefined
  let exposed = false
  let changed: PortraitLayer['patch']
  // Only needed if two different sleeve/book cuts share a single frame.
  // Both half-resolution paths must receive the full union of dirty pixels.
  let union: CanvasRenderingContext2D | undefined
  function sleeveUnion() {
    if (!union) {
      const el = document.createElement('canvas')
      el.width = 564; el.height = 612
      union = el.getContext('2d')!
    }
    union.clearRect(0,0,564,612)
    union.drawImage(c.canvas,-248,-218)
    return {x:248,y:218,canvas:union.canvas}
  }
  function preparePat(arm: HTMLImageElement, ax: number, ay: number) {
    if (!parts) return
    const tile = (width: number, height: number) => {
      const el = document.createElement('canvas')
      el.width = width; el.height = height
      return el.getContext('2d')!
    }
    const { base, support, folio } = parts
    const clean = tile(w, h)
    clean.drawImage(base.image, base.x - x, base.y - y)
    const front = tile(812, 836)
    front.drawImage(arm, ax, ay)
    for (const part of [support, folio]) front.drawImage(part.image, part.x, part.y)
    pat = {
      clean: clean.canvas, cleanMask: alphaOf(clean), returning: tile(w, h),
      mask: alphaOf(front), stroke: 0,
      flex(slope) {
        if (slope === this.stroke) return
        this.stroke = slope
        // x=288 cuts through the forearm alone, before the repaired shoulder
        // and the book. The vertical displacement is zero along that edge.
        // Always sample the pristine PNG, never the previously shifted hand.
        front.save()
        front.beginPath()
        front.rect(0, 558, elbow, 267)
        front.clip()
        front.clearRect(0, 558, elbow, 267)
        front.transform(1, -slope, 0, 1, 0, elbow * slope)
        front.drawImage(arm, ax, ay)
        front.restore()
      },
    }
    return front.canvas
  }
  return {
    area: { x: 0, y: 0, w: W, h: H },
    faceOffset: face,
    canvas: c.canvas,
    balance: switchable,
    setHead(next) {
      // Raised pen tips cross the join. Rebuild their small backing from
      // the new head before the next paint, never stamping over the nib.
      if (raised?.active) raised.restore()
      raised = undefined
      if (!originalHead) {
        originalHead = surface(musicHeadHeight)
        originalHead.drawImage(c.canvas, 0, 0)
      }
      replaceHead(c, next?.image ?? originalHead.canvas)
      alpha.set(next?.alpha ?? alphaOf(originalHead))
    },
    preparePat,
    prepareRaise: lift?.prepare,
    get raiseReady() { return !!lift?.ready },
    prepareClose: close?.prepare,
    get closeReady() { return !!close?.art },
    raisedAt(px, py) { return (raised?.handAt(px,py) ?? 0) >= 48 },
    get patch() { return changed },
    get visible() { return visible },
    paint(p, patArm, stroke = 0) {
      visible = !switchable || !!p.holding
      const next = !!pat && !!patArm && visible
      const closing = visible && !next && close?.art ? p.folioClose : undefined
      const raising = visible && !next && !closing && !p.folioTilt && lift?.ready && p.raisedPen
      const lowering = !!raised?.active && !raising
      if (lowering) raised!.restore()
      if (next) pat?.flex(stroke)
      const switching = next !== exposed
      if (pat && switching) {
        patch?.paint()
        folio?.reset()
        exposed = next
        c.clearRect(x, y, w, h)
        if (exposed) {
          c.drawImage(pat.clean, x, y)
          changed = lowering ? sleeveUnion() : { x, y, canvas: pat.clean }
          return true
        }
        c.drawImage(source, x, y, w, h, x, y, w, h)
      }
      if (exposed) return false
      if (raising && lift) {
        let resetBook = false
        if (!raised?.active) {
          const resetPen = patch?.paint() ?? false
          resetBook = !!folio?.paint(0, patch, resetPen)
          raised ??= lift.create(c)
        }
        if (raised) {
          const dirty = raised.paint(raising.kind, raising.angle)
          changed = switching || resetBook ? sleeveUnion() : raised
          return dirty
        }
      }
      const angle = visible && folio && !closing ? p.folioTilt ?? 0 : 0
      let note = visible ? p.writing : undefined
      if (angle) note = { x: (note?.x ?? 0) + 32 * angle, y: (note?.y ?? 0) - 96 * angle,
        contact: false, lean: note?.lean ?? 0 }
      if (pen && note && !patch) patch = handPatch(c, pen, idle)
      const dirty = patch?.paint(note) ?? false
      const turned = folio?.paint(angle, patch, dirty, closing)
      if (lowering) {
        // Take the current nib with us on the same frame as the return.
        if (turned) changed = sleeveUnion()
        else {
          const {x, y, canvas} = raised!
          const out = canvas.getContext('2d')!
          out.clearRect(0,0,canvas.width,canvas.height)
          out.drawImage(c.canvas,-x,-y)
          changed = raised
        }
        return true
      }
      if (pat && switching) {
        // Include this frame's returning pen in the larger sleeve upload.
        pat.returning.clearRect(0, 0, w, h)
        pat.returning.drawImage(c.canvas, -x, -y)
        changed = { x, y, canvas: pat.returning.canvas }
        return true
      }
      changed = turned ?? patch
      return dirty || !!turned
    },
    alphaAt(px, py) {
      if (!visible) return
      const u = Math.floor(px), v = Math.floor(py)
      if (exposed && pat && u >= x && u < x+w && v >= y && v < y+h)
        return pat.cleanMask[(v-y) * w + u-x]
      if (folio?.closing && patch && u < patch.x)
        return Math.max(alpha[v * W + u],patch.tailAt(px,py))
      return raised?.alphaAt(px,py) ?? alpha[v * W + u]
    },
    frontAt(px, py) {
      if (!exposed || !pat || px < 0 || px >= 812) return false
      // Invert the same elbow displacement without including Asahi in the
      // click area or reading canvas pixels during the performance.
      const v = Math.floor(py - Math.max(0, elbow - px) * pat.stroke)
      return v >= 0 && v < 836 && pat.mask[v * 812 + Math.floor(px)] >= 48
    },
  }
}
