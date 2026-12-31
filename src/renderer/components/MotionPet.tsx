// SPDX-License-Identifier: MPL-2.0
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Portrait, W, H, type StandingLayer } from '../../motion/portrait'
import { startPlayer, type PlayerOptions } from '../../motion/player'
import type { LightEffectsConfig } from '../../motion/effects'
import type { AsahiConfig } from '../../motion/asahi'
import type { Posture } from '../../shared/types'
import { holdLayer, loadSheet, loadStanding, loadSeated, type Sheet } from '../../motion/pose-sheet'
import { loadExpressionPatches } from '../../motion/expressions'

type Props = Omit<PlayerOptions, 'effectsConfig' | 'asahiConfig'> & {
  source: string
  furnitureSettings?: import('../../shared/furniture').FurnitureSettings
  sheet?: Sheet
  framing?: 'close' | 'full'
  posture?: Posture
  onPostureChange?(posture:Posture): void
  height: number
  closeHeight?: number
  effectsConfig?: LightEffectsConfig
  asahiConfig?: AsahiConfig
  onReady?: () => void
  onFailure: (reason: Error) => void
}

const frameRatio = (standing?: StandingLayer) => standing ? W / standing.height + .025 : 310 / 400
type Seat = NonNullable<Sheet['seated']>

// Source and host are the only mounting dependencies. Text, window side,
// scale and parent UI changes must not reset blinking, gestures or speech.
export function MotionPet(props: Props) {
  const { source, sheet, host, selfTest } = props
  const ref = useRef<HTMLDivElement>(null)
  const current = useRef(props)
  current.current = props
  const requested = props.framing === 'full' ? sheet?.standing : undefined
  const [loaded, setLoaded] = useState<{ art: NonNullable<Sheet['standing']>; layer?: StandingLayer }>()
  const full = requested && loaded?.art === requested ? loaded.layer : undefined
  const [chairs, setChairs] = useState(() => new Map<Seat, StandingLayer | null>())
  const requests = useRef(new WeakMap<Seat, Promise<StandingLayer | null>>())
  const preferred = props.posture ?? 'stand'
  const choice = requested ? preferred : 'stand'
  const cross = sheet?.cross
  const missingCross = choice === 'cross' && (!cross || chairs.get(cross) === null)
  const seat = choice === 'sit' || missingCross ? sheet?.seated : choice === 'cross' ? cross : undefined
  const seated = seat && chairs.get(seat)
  const frame = useRef<StandingLayer | undefined>(undefined)
  // Keep the last displayed crop until both seated plates are ready. This
  // also preserves the close-up on first use and the other chair on a swap.
  const standing = !full ? full
    : seat && seated === undefined ? frame.current : seated ?? full
  const actual: Posture = !standing?.drop ? 'stand'
    : cross && standing === chairs.get(cross) ? 'cross' : 'sit'
  const visibleSeat = useRef<'sit' | 'cross' | undefined>(undefined)
  useLayoutEffect(() => { visibleSeat.current = actual === 'stand' ? undefined : actual }, [actual])
  // On first mount the full-body extension decodes after the base portrait.
  // Do not offer a draggable close-up for a few frames and swap it under the
  // pointer. A failed extension still reveals the working fallback. Later
  // user-initiated changes keep showing the previous pose while decoding.
  const revealed = useRef(false)
  const waiting = !revealed.current && !!requested &&
    (loaded?.art !== requested || (!!full && !!seat && seated === undefined))
  useLayoutEffect(() => { if (!waiting) revealed.current = true }, [waiting])
  const height = standing ? props.height : props.closeHeight ?? props.height
  // Keep a single player, job set and face. Decode on the first request.
  // A late result never reverses a newer choice.
  const toLoad = seat && !chairs.has(seat) ? seat : undefined
  useEffect(() => {
    if (!toLoad || chairs.has(toLoad)) return
    let disposed = false
    // Rapid re-selection shares even an in-flight decode. A damaged cross
    // layer falls back to sitting, a damaged base seat to standing.
    const task = requests.current.get(toLoad) ?? loadSeated(toLoad).catch(() => null)
    requests.current.set(toLoad, task)
    task.then(layer => {
      if (!disposed) setChairs(previous => new Map(previous).set(toLoad, layer))
    })
    return () => { disposed = true }
  }, [toLoad, chairs])
  useLayoutEffect(()=>{current.current.onPostureChange?.(actual)},[actual])
  const update = useRef<((next?: StandingLayer) => void) | undefined>(undefined)

  useLayoutEffect(() => {
    frame.current = standing
    update.current?.(standing)
  }, [standing, requested])

  useEffect(() => {
    const el = ref.current!
    let disposed = false, stop: (() => void) | undefined
    async function mount() {
      const image = new Image()
      image.src = source
      const [paint, patches] = await Promise.all([
        sheet && loadSheet(sheet, true),
        sheet?.expressions ? loadExpressionPatches(sheet.expressions).catch(() => undefined) : undefined,
        image.decode(),
      ])
      if (disposed) return
      const plate = paint && holdLayer(paint, image, true, sheet?.registration)
      function surface() {
        const c = document.createElement('canvas')
        c.style.height = '100%'
        c.style.touchAction = 'none'
        c.setAttribute('aria-label', '樱小路露娜')
        return c
      }
      let canvas = surface()
      let portrait: Portrait
      try { portrait = new Portrait(canvas, image, false, plate, patches) }
      catch {
        // A failed WebGL setup leaves its canvas ineligible for a 2D context.
        canvas = surface()
        portrait = new Portrait(canvas, image, true, plate, patches)
      }
      el.replaceChildren(canvas)
      try {
        const art = sheet?.standing
        let started = false
        update.current = next => {
          if (current.current.framing === 'full' && art && !next && !started) {
            started = true
            loadStanding(art, image, plate).then(
              layer => { if (!disposed) setLoaded({ art, layer }) },
              // A missing extension should never disable the working close-up.
              () => { if (!disposed) setLoaded({ art }) },
            )
          }
          canvas.style.width = (100 * W / (next?.height ?? H) / frameRatio(next)) + '%'
          portrait.setStanding(next)
        }
        update.current(frame.current)
        stop = startPlayer(canvas, portrait, {
          host, selfTest, reactions: sheet?.reactions, music: sheet?.music,
          loadFurniture: current.current.loadFurniture,
          seat: () => visibleSeat.current,
          furniture: () => frame.current && current.current.framing === 'full' ? current.current.furnitureSettings : undefined,
          onFurniture: kind => current.current.onFurniture?.(kind),
          preview: selfTest ? current.current.preview : undefined,
          previewRaise: selfTest ? current.current.previewRaise : undefined,
          asahiReady: selfTest ? current.current.asahiReady : undefined,
          effects: sheet?.effects,
          asahi: sheet?.asahi,
          asahiConfig: () => current.current.asahiConfig,
          patches,
          effectsConfig: () => current.current.effectsConfig,
          hover: yes => current.current.hover?.(yes),
          dragging: yes => current.current.dragging?.(yes),
          doubleClick: current.current.doubleClick ? () => current.current.doubleClick?.() : undefined,
          action: id => current.current.action?.(id),
          line: text => current.current.line(text),
          allowLines: () => current.current.allowLines?.() ?? true,
          activity: () => current.current.activity?.(),
          userTitle: () => current.current.userTitle?.(),
        })
        current.current.onReady?.()
      } catch (error) {
        portrait.dispose()
        throw error
      }
    }
    mount().catch(e => { if (!disposed) current.current.onFailure(e) })
    return () => {
      disposed = true
      update.current = undefined
      stop?.()
      el.replaceChildren()
    }
  }, [source, sheet, host, selfTest])

  return <div ref={ref} className="luna-motion" data-framing={standing ? 'full' : 'close'}
    data-posture={actual}
    data-seated-error={missingCross || (choice === 'sit' && !seat) || seated === null ? 'true' : undefined}
    data-standing-error={requested && requested === loaded?.art && !full ? 'true' : undefined} style={{
    position: 'relative', width: height * frameRatio(standing), height, display: waiting ? 'none' : 'flex', alignItems: 'flex-end',
    justifyContent: 'center', flexShrink: 0, pointerEvents: 'auto', userSelect: 'none',
  }} />
}
