// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef } from 'react'
import type { AsahiManifest } from '../motion/asahi'
import { AsahiTossPhysics, type DustPuff, type TossFace } from '../motion/asahi-physics'

type FxSprites = Partial<Record<'star-gold' | 'star-soft' | 'dizzy-ring' | 'puff-dust', HTMLImageElement>>
type FaceSprites = Partial<Record<TossFace, HTMLImageElement>>

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, r: number, fill: string) {
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4
    const rad = i % 2 === 0 ? r : r * 0.36
    const px = Math.cos(angle) * rad
    const py = Math.sin(angle) * rad
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

function drawPuff(ctx: CanvasRenderingContext2D, puff: DustPuff, sprite?: HTMLImageElement) {
  ctx.save()
  ctx.translate(puff.x, puff.y)
  ctx.rotate(puff.rotation)
  ctx.globalAlpha = Math.max(0, puff.alpha)
  if (sprite) {
    ctx.drawImage(sprite, -puff.size, -puff.size, puff.size * 2, puff.size * 2)
  } else {
    ctx.fillStyle = 'rgba(255, 248, 236, 0.78)'
    ctx.beginPath()
    ctx.arc(0, 0, puff.size * 0.55, 0, Math.PI * 2)
    ctx.arc(-puff.size * 0.38, puff.size * 0.14, puff.size * 0.38, 0, Math.PI * 2)
    ctx.arc(puff.size * 0.36, puff.size * 0.12, puff.size * 0.35, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

export function AsahiTossOverlay({ asahi }: { asahi?: AsahiManifest }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const facesRef = useRef<FaceSprites>({})
  const fxRef = useRef<FxSprites>({})

  useEffect(() => {
    if (!asahi) return
    let cancelled = false
    const faceKeys = Object.keys(asahi.sprites) as TossFace[]
    void Promise.all(
      faceKeys.map(async key => {
        const src = asahi.sprites[key]
        if (!src) return
        const img = await loadImage(src)
        if (!cancelled && img) facesRef.current[key] = img
      }),
    )
    if (asahi.fx) {
      const fxKeys = ['star-gold', 'star-soft', 'dizzy-ring', 'puff-dust'] as const
      void Promise.all(
        fxKeys.map(async key => {
          const src = asahi.fx?.[key]
          if (!src) return
          const img = await loadImage(src)
          if (!cancelled && img) fxRef.current[key] = img
        }),
      )
    }
    return () => { cancelled = true }
  }, [asahi])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let dpr = 1, width = 1, height = 1
    let physics: AsahiTossPhysics | null = null
    const resize = () => {
      dpr = window.devicePixelRatio || 1
      width = window.innerWidth
      height = window.innerHeight
      const w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr))
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
    }
    const resizeActive = () => { if (physics) resize() }
    window.addEventListener('resize', resizeActive)

    let tossId = 0
    let activeSlot = 0
    let lastReturnX = 0
    let lastReturnY = 0
    let lastTime = performance.now()
    let lastMoveTime = lastTime
    let rafId: number | undefined

    const clearCanvas = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }

    const stopLoop = () => {
      if (rafId !== undefined) {
        cancelAnimationFrame(rafId)
        rafId = undefined
      }
      // Drop the full work-area backing store even while reusing this window.
      canvas.width = canvas.height = 1
    }

    const tick = (now: number) => {
      if (!physics) {
        stopLoop()
        return
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const snap = physics.step(dt)

      clearCanvas()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      // Dust puffs behind Asahi
      const puffSprite = fxRef.current['puff-dust']
      for (const puff of snap.puffs) {
        drawPuff(ctx, puff, puffSprite)
      }

      // Draw Asahi plush with squash/stretch (96 matches player.ts tile scale baseline)
      const sprite = facesRef.current[snap.face] ?? facesRef.current.effort ?? facesRef.current.focus
      const drawSize = 96 * snap.scale
      if (sprite) {
        ctx.save()
        ctx.translate(snap.x, snap.y)
        ctx.rotate(snap.angle)
        ctx.scale(snap.sx, snap.sy)
        ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize)
        ctx.restore()
      }

      // Dizzy halo and orbiting stars follow true rotated head, keeping spiral eyes 100% clear
      if (snap.state === 'dizzy') {
        const rx = drawSize * 0.36
        const ry = drawSize * 0.14
        const rawHaloX = snap.x + Math.sin(snap.angle) * drawSize * 0.56
        const rawHaloY = snap.y - Math.cos(snap.angle) * drawSize * 0.56
        let haloX = Math.max(rx + 14, Math.min(width - rx - 14, rawHaloX))
        let haloY = Math.max(ry + 18, Math.min(height - ry - 18, rawHaloY))
        // If clamping pushed the halo back over the face (e.g. upside-down on floor), place it cleanly above the plush
        if (Math.hypot(haloX - snap.x, haloY - snap.y) < drawSize * 0.42) {
          haloX = Math.max(rx + 14, Math.min(width - rx - 14, snap.x))
          haloY = Math.max(ry + 18, snap.y - drawSize * 0.56)
        }
        const ringSprite = fxRef.current['dizzy-ring']
        ctx.save()
        ctx.translate(haloX, haloY)
        if (ringSprite) {
          ctx.rotate(Math.sin(snap.haloPhase) * 0.12)
          ctx.globalAlpha = 0.85
          ctx.drawImage(ringSprite, -rx * 1.15, -ry * 1.4, rx * 2.3, ry * 2.8)
        } else {
          ctx.strokeStyle = 'rgba(248, 212, 128, 0.78)'
          ctx.lineWidth = 2.2
          ctx.beginPath()
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.restore()

        const starGold = fxRef.current['star-gold']
        const starSoft = fxRef.current['star-soft']
        for (let i = 0; i < 3; i++) {
          const theta = snap.starPhase + (i * Math.PI * 2) / 3
          const sx = haloX + Math.cos(theta) * rx
          const sy = haloY + Math.sin(theta) * ry
          const size = (i === 0 ? 18 : 14) * snap.scale
          const starImg = i === 0 ? starGold : starSoft
          ctx.save()
          ctx.translate(sx, sy)
          ctx.rotate(theta * 0.8)
          if (starImg) {
            ctx.drawImage(starImg, -size / 2, -size / 2, size, size)
          } else {
            drawFourPointStar(ctx, size * 0.55, i === 0 ? '#ffd86b' : '#fff2bd')
          }
          ctx.restore()
        }
      }

      if (snap.state === 'done') {
        physics = null
        stopLoop()
        window.luna.finishAsahiToss?.({
          tossId,
          slot: activeSlot,
          landed: snap.landed,
          dizzy: snap.dizzy,
          returnX: lastReturnX,
          returnY: lastReturnY,
        })
        return
      }
      rafId = requestAnimationFrame(tick)
    }

    const startLoop = () => {
      if (rafId === undefined) {
        lastTime = performance.now()
        rafId = requestAnimationFrame(tick)
      }
    }

    const unsub = window.luna.onAsahiTossMessage?.(msg => {
      if (msg.type === 'start') {
        resize()
        tossId = msg.tossId
        activeSlot = msg.slot
        lastReturnX = msg.returnX
        lastReturnY = msg.returnY
        // The first grab may wait for this renderer to load. Use the
        // producer's clock throughout, even for a burst of queued messages.
        lastMoveTime = msg.at
        physics = new AsahiTossPhysics(
          { width, height },
          {
            x: msg.screenX,
            y: msg.screenY,
            scale: msg.scale,
            returnX: msg.returnX,
            returnY: msg.returnY,
          },
        )
        startLoop()
      } else if (msg.type === 'move' && physics) {
        const now = msg.at
        const dt = Math.max(0.004, (now - lastMoveTime) / 1000)
        lastMoveTime = now
        physics.move(msg.screenX, msg.screenY, dt, now / 1000)
      } else if (msg.type === 'release' && physics) {
        physics.release(msg.at / 1000)
      } else if (msg.type === 'target' && physics) {
        lastReturnX = msg.returnX
        lastReturnY = msg.returnY
        physics.setTarget(msg.returnX, msg.returnY)
      } else if (msg.type === 'cancel') {
        physics = null
        stopLoop()
      }
    })

    return () => {
      unsub?.()
      window.removeEventListener('resize', resizeActive)
      stopLoop()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        background: 'transparent',
      }}
    />
  )
}
