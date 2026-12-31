// SPDX-License-Identifier: MPL-2.0
import { Details } from './details'
import { shade } from './acting'
import type { Hold } from './timing'
import type { ReactionVariant } from './variants'
import type { ExpressionPatches } from '../expressions'
import type { MoodId } from '../../shared/types'
import { perform, rubStroke, type ReactionSheet, type Cels } from './performance'
import { IRIS_HIDDEN, PATCH } from '../face'
import type { StandingLayer } from '../portrait'
import { musicHeadHeight, replaceHead, type MusicArt } from '../music-art'
import { paintTea, teaDuration, type TeaLayers } from '../tea'
import { compileProgram, createGlContext, createHalfCanvas, uploadTexture } from '../webgl'
import { skeleton, W, H } from './body'

type Rig = ReturnType<typeof skeleton>

function cell(w = W, h = H, frequent = false) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d', { willReadFrequently: frequent })!
}

function gpu(gl: WebGLRenderingContext, plate: HTMLCanvasElement, mask: Details, rig: Rig) {
  const program = compileProgram(gl, `
    attribute vec2 pixel,point;
    varying vec2 pos;
    void main(){
      pos=pixel;
      gl_Position=vec4(point.x/543.-1.,1.-point.y/1120.,0.,1.);
    }`, `
    precision highp float;
    varying vec2 pos;
    uniform sampler2D plate,expression;
    uniform vec4 bounds;
    uniform bool minified;
    void main(){
      vec4 base=texture2D(plate,pos);
      vec2 p=(pos*vec2(1086.,2240.)-bounds.xy)/bounds.zw;
      if(p.x>0. && p.x<1. && p.y>0. && p.y<1.){
        vec4 face;
        if(minified){
          vec2 d=vec2(.56)/bounds.zw;
          vec2 e=vec2(d.x,-d.y);
          face=.25*(texture2D(expression,p+d)+texture2D(expression,p-d)
                   +texture2D(expression,p+e)+texture2D(expression,p-e));
        }else face=texture2D(expression,p);
        base=face+base*(1.-face.a);
      }
      gl_FragColor=base;
    }`)
  const buffers: WebGLBuffer[] = []
  const textures: WebGLTexture[] = []
  const loc = (k: string) => gl.getUniformLocation(program, k)
  const box = loc('bounds')
  const plateLoc = loc('plate')
  const minifiedLoc = loc('minified')
  function buffer(key: string, a: Float32Array, usage: number) {
    const b = gl.createBuffer()!
    buffers.push(b)
    const i = gl.getAttribLocation(program, key)
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, a, usage)
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0)
    return b
  }
  buffer('pixel', rig.uv, gl.STATIC_DRAW)
  const pointBuf = buffer('point', rig.xy, gl.DYNAMIC_DRAW)
  const indexBuf = gl.createBuffer()!
  buffers.push(indexBuf)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, rig.indices, gl.STATIC_DRAW)
  textures.push(uploadTexture(gl, 0, plateLoc, plate))
  textures.push(uploadTexture(gl, 1, loc('expression'), mask.canvas))
  let halfReady: HTMLCanvasElement | undefined

  function paint(r: Rig, drop: number, dirty: boolean, headDirty: boolean, halfPlate?: HTMLCanvasElement) {
    if (gl.isContextLost()) return false
    if (headDirty) {
      gl.activeTexture(gl.TEXTURE0)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, plate)
    }
    if (halfPlate && halfReady !== halfPlate) {
      if (!halfReady) textures.push(uploadTexture(gl, 2, null, halfPlate))
      else {
        gl.activeTexture(gl.TEXTURE2)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, halfPlate)
      }
      halfReady = halfPlate
    }
    gl.uniform1i(minifiedLoc, halfPlate && halfReady ? 1 : 0)
    gl.uniform1i(plateLoc, halfPlate && halfReady ? 2 : 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, r.xy)
    gl.uniform4f(box, PATCH.x, PATCH.y + drop, PATCH.w, PATCH.h)
    if (dirty) {
      gl.activeTexture(gl.TEXTURE1)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, mask.canvas)
    }
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawElements(gl.TRIANGLES, r.indices.length, gl.UNSIGNED_SHORT, 0)
    return true
  }

  function dispose() {
    gl.useProgram(null)
    for (const t of textures) gl.deleteTexture(t)
    for (const b of buffers) gl.deleteBuffer(b)
    gl.deleteProgram(program)
  }

  return { paint, dispose }
}

// A browser with WebGL disabled uses the same joints. Resample the moving
// region as horizontal spans, leaving the untouched shoes at native resolution.
function cpu(canvas: HTMLCanvasElement, plate: HTMLCanvasElement, mask: Details) {
  const target = canvas.getContext('2d')!, frame = target.createImageData(W, H), dst = frame.data
  const src = plate.getContext('2d')!.getImageData(0, 0, W, H).data
  const c = cell(PATCH.w, PATCH.h, true)
  const { x, y, w, h } = PATCH
  dst.set(src)
  return (r: Rig, drop: number, dirty: boolean, headDirty: boolean) => {
    const { xy, cols, rows } = r, n = cols + 1
    if (headDirty) src.set(plate.getContext('2d')!.getImageData(0, drop, W, musicHeadHeight).data, drop * W * 4)
    if (dirty || headDirty) {
      c.clearRect(0, 0, w, h)
      c.drawImage(plate, -x, -y - drop)
      c.drawImage(mask.canvas, 0, 0, w, h)
      const face = c.getImageData(0, 0, w, h).data
      for (let j = 0; j < h; j++) src.set(face.subarray(4 * j * w, 4 * (j + 1) * w), 4 * ((y + drop + j) * W + x))
    }
    const sx = W / cols, sy = H / rows
    for (let py = drop; py < drop + 1368; py++) {
      const iy = Math.floor(py / sy), f = py / sy - iy
      let b = iy * n * 2
      for (let l = 0; l < cols; l++, b += 2) {
        const k = b + n * 2, left = l * sx
        const dx = left - xy[b] * (1 - f) - xy[k] * f, dy = py - xy[b + 1] * (1 - f) - xy[k + 1] * f
        const vx = 1 - ((xy[b + 2] - xy[b]) * (1 - f) + (xy[k + 2] - xy[k]) * f) / sx
        const vy = -((xy[b + 3] - xy[b + 1]) * (1 - f) + (xy[k + 3] - xy[k + 1]) * f) / sx
        const to = Math.ceil((l + 1) * sx)
        for (let px = Math.ceil(left); px < to; px++) {
          const X = px + dx + vx * (px - left), Y = py + dy + vy * (px - left)
          const a = Math.floor(X), d = Math.floor(Y), p = (py * W + px) * 4
          if (a < 0 || a >= W - 1 || d < 0) { dst[p + 3] = 0; continue }
          const s = (d * W + a) * 4, j = s + W * 4, hx = X - a, hy = Y - d
          const aa = (1 - hx) * (1 - hy), ab = hx * (1 - hy), ba = (1 - hx) * hy, bb = hx * hy
          for (let m = 0; m < 4; m++) dst[p + m] = aa * src[s + m] + ab * src[s + 4 + m] + ba * src[j + m] + bb * src[j + 4 + m]
        }
      }
    }
    target.putImageData(frame, 0, 0)
    return true
  }
}

// One rig and one plate for the current framing. Preserves body.ts contact
// sampling and standing/seated joins while sharing Portrait's WebGL base,
// 0.5x prefiltering, and context-loss recovery.
export function createStage(source: HTMLImageElement, sheet: ReactionSheet,
                            lower?: StandingLayer, software = false, patches?: ExpressionPatches,
                            music?: () => MusicArt | undefined) {
  const drop = lower?.drop ?? 0
  const height = lower?.height ?? sheet.height
  const plate = cell()
  plate.drawImage(source, 0, drop)
  if (lower) {
    const { cutY, feather } = lower
    const image = (lower.book ?? lower).image
    const h = height - cutY
    plate.clearRect(0, cutY, W, H - cutY)
    if (feather) plate.drawImage(image, 0, h, W, feather, 0, cutY, W, feather)
    plate.drawImage(image, 0, feather, W, h - feather, 0, cutY + feather, W, h - feather)
  }
  const face = new Details(source, patches), rig = skeleton(drop)
  const composite = cell(W, height)
  const lifecycle = new AbortController()
  let filteredPlate: HTMLCanvasElement | undefined
  let wearing: MusicArt | undefined
  let backing = cellCanvas()
  function cellCanvas() {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    return c
  }
  const gl = software ? null : createGlContext(backing)
  let glRenderer: ReturnType<typeof gpu> | undefined
  let cpuPaint: ReturnType<typeof cpu> | undefined
  let contextLost = false

  if (gl) {
    try {
      glRenderer = gpu(gl, plate.canvas, face, rig)
      const { signal } = lifecycle
      backing.addEventListener('webglcontextlost', e => {
        e.preventDefault()
        contextLost = true
        glRenderer = undefined
      }, { signal })
      backing.addEventListener('webglcontextrestored', () => {
        contextLost = false
        try {
          glRenderer = gpu(gl, plate.canvas, face, rig)
        } catch {
          contextLost = true
          glRenderer = undefined
        }
      }, { signal })
    } catch {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      backing = cellCanvas()
      cpuPaint = cpu(backing, plate.canvas, face)
    }
  } else {
    cpuPaint = cpu(backing, plate.canvas, face)
  }

  function draw(cels: Cels, id: number, time: number, enteringBlink = 0, mood?: MoodId, variant?: ReactionVariant, hold?: Hold) {
    const art = music?.()
    const { p, lid, joint, u } = rig.sample(id, time, variant, !!art, hold)
    // Only the intentional closure of 06 can use this artwork. A blink
    // inherited from the previous pose must never summon the rubbing eyes.
    const rubLids = id === 5 && !hold && p.blink >= IRIS_HIDDEN && cels['reach/lids']
    const closed = rubLids ? { art: rubLids.pic, stroke: rubStroke(u) } : undefined
    if (p.facePatch !== 'P0-06') shade(p, mood, u, id)
    // A blink already in progress belongs to the preceding expression, except
    // during HD face-patch expressions (P2-17 / P0-06) which pause normal blinks.
    if (!p.facePatch) {
      if (enteringBlink > p.blink) p.eyeAccent = undefined
      p.blink = Math.max(p.blink, enteringBlink)
    } else {
      p.blink = 0
    }
    renderBase(face.paint(id, u, p, lid, closed), art)
    perform(composite, sheet, cels, id, u, !!drop, joint, time, variant)
    composite.restore()
    const [cx, cy] = joint(561, 293)
    return { cx, cy: cy + drop, state: p.state }
  }

  function drawTea(layers: TeaLayers, seconds: number, enteringBlink = 0, returningToBook = false, hold?: Hold) {
    const art = music?.()
    const { p, lid, joint } = rig.sample('tea', seconds, undefined, !!art, hold)
    const close = returningToBook ? Math.max(0, Math.min(1, 1 - (teaDuration - seconds) / .1)) : 0
    p.blink = Math.max(p.blink, enteringBlink * Math.max(0, 1 - seconds / .17), close * close * (3 - 2 * close))
    renderBase(face.paintTea(p, lid), art)
    paintTea(composite, layers, seconds, joint)
    composite.restore()
    const [cx, cy] = joint(561, 293)
    return { cx, cy: cy + drop, state: p.state }
  }

  function renderBase(dirty: boolean, art?: MusicArt) {
    const headDirty = wearing !== art
    if (headDirty) {
      wearing = art
      replaceHead(plate, art?.M01.image ?? source, drop)
      filteredPlate = undefined
    }
    let half: HTMLCanvasElement | undefined
    if (lower && glRenderer) {
      const rectH = composite.canvas.getBoundingClientRect().height
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
      const ratio = rectH > 0 ? (rectH * dpr) / height : 0
      if (ratio > 0 && ratio < 0.47) {
        half = filteredPlate ??= createHalfCanvas(plate.canvas, W, H)
      }
    }

    let drewBacking = false
    if (glRenderer && !contextLost) {
      drewBacking = glRenderer.paint(rig, drop, dirty, headDirty, half)
    } else if (cpuPaint) {
      drewBacking = cpuPaint(rig, drop, dirty, headDirty)
    }
    composite.clearRect(0, 0, W, height)
    if (lower?.back) {
      const b = lower.back
      composite.drawImage(half ? b.compact : b.image, b.x, b.y, b.width, b.height)
    }
    if (drewBacking) {
      composite.drawImage(backing, 0, 0)
    } else {
      // Graceful fallback frame while a lost WebGL context restores.
      composite.drawImage(plate.canvas, 0, 0)
      composite.drawImage(face.canvas, PATCH.x, PATCH.y + drop, PATCH.w, PATCH.h)
    }
    composite.save()
    if (drop) composite.translate(0, drop)
  }

  function dispose() {
    lifecycle.abort()
    glRenderer?.dispose()
    glRenderer = undefined
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    for (const c of [plate.canvas, backing, composite.canvas, filteredPlate]) {
      if (c) c.width = c.height = 1
    }
  }

  return { draw, drawTea, canvas: composite.canvas, lower, dispose, engine: gl && !cpuPaint ? 'webgl' : 'canvas' }
}
