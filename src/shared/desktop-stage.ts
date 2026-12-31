// SPDX-License-Identifier: MPL-2.0
import { activeScale, actorInset, fitActor, stageSize, stagePlacement } from './stage'
import type { LunaSettings, PanelSide, WindowBoundsInfo } from './types'

type Area = WindowBoundsInfo['workArea']
type Appearance = LunaSettings['appearance']
type Position = NonNullable<Appearance['windowPosition']>

// The desktop has separate panels. Reserve a lane on *each* side for a
// bubble or menu so changing sides never relocates the native window.
export function desktopSize(appearance: Appearance, area: Area) {
  const scale = activeScale(appearance)
  const { height } = stageSize(scale, area, appearance.framing)
  const slot = Math.round(520 * scale) * 310 / 400
  const lane = 336 + 14 + 12
  return { width: Math.min(area.width, 2 * Math.ceil(slot / 2 + lane)), height }
}

export function homeStage(appearance: Appearance, area: Area) {
  const size = desktopSize(appearance, area)
  const inset = actorInset(activeScale(appearance), size.width, size.height, appearance.framing)
  return { ...size, x: Math.round(area.x + area.width - inset - size.width / 2),
    y: area.y + area.height - size.height }
}

export function storedSize(pos: Position) {
  return Number.isSafeInteger(pos.width) && Number.isSafeInteger(pos.height) &&
    pos.width! > 0 && pos.width! < 100000 && pos.height! > 0 && pos.height! < 100000
    ? { width: pos.width!, height: pos.height! } : undefined
}

// Match the character, not an off-screen bubble lane. The original viewport
// is recorded so a restart or DPI change cannot change the horizontal anchor.
export function actorArea(bounds: Area, a: Appearance): Area {
  const h = fitActor(activeScale(a), bounds.width, bounds.height, a.framing)
  const w = Math.max(1, Math.round(h * (a.framing === 'full' ? 1086 / 2240 : 310 / 400)))
  return { x: Math.round(bounds.x + (bounds.width - w) / 2),
    y: bounds.y + bounds.height - 6 - h, width: w, height: h }
}

// Only topology changes, restart, explicit rescue or resizing use this path.
// A drop commits the actual bounds as-is, even across a taskbar or two screens.
export function refitDesktop(bounds: Area, a: Appearance, workArea: Area, display = workArea) {
  const size = desktopSize(a, workArea)
  const next = { ...size, x: Math.round(bounds.x + (bounds.width - size.width) / 2),
    y: bounds.y + bounds.height - size.height }
  const box = actorArea(next, a)
  if (box.x >= display.x + display.width || box.x + box.width <= display.x ||
      box.y >= display.y + display.height || box.y + box.height <= display.y)
    return homeStage(a, workArea)
  return next
}

export function restoreDesktop(a: Appearance, workArea: Area, display = workArea) {
  const p = a.windowPosition
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return homeStage(a, workArea)
  const saved = storedSize(p)
  if (saved) return refitDesktop({ x: p.x, y: p.y, ...saved }, a, workArea, display)
  // Old releases positioned the character at one end of a one-sided stage.
  // Reconstruct the same visible centre once. Do not assume all old x/y pairs
  // describe the new centred window.
  const old = stageSize(activeScale(a), workArea, a.framing)
  const side = p.side ?? stagePlacement({ ...p, ...old, workArea }).side
  const inset = actorInset(activeScale(a), old.width, old.height, a.framing)
  const center = p.x + (side === 'left' ? old.width - inset : inset)
  const size = desktopSize(a, workArea)
  return refitDesktop({ ...size, x: Math.round(center - size.width / 2),
    y: p.y + old.height - size.height }, a, workArea, display)
}

// Five 32px actions, four 6px gaps, 6px padding and a 1px border on both sides.
// A vertical strip cannot fit if only the lower part of Luna remains on screen.
export function dockPlacement(height: number, clippedTop: number, clippedBottom: number) {
  const floor = 6
  const below = Math.max(0, clippedBottom - floor)
  const space = Math.max(0, height - clippedTop - floor - below)
  const horizontal = space < 198 + 8
  const gap = Math.max(0, Math.min(24, space - (horizontal ? 46 : 198) - 4))
  return { horizontal, bottom: below + gap }
}

// Peeking is an optional visual response. Measure the actual drawing frame,
// never its wider layout column. A deliberate partial drop stays where it was.
export function peekAtDrop(bounds: WindowBoundsInfo, frame: { left: number; width: number },
                           enabled: boolean): PanelSide | 'none' {
  if (!enabled || !Number.isFinite(frame.left) || !(frame.width > 0)) return 'none'
  const area = bounds.workArea
  const left = bounds.x + frame.left - area.x
  const right = area.width - left - frame.width
  if (left >= -14 && left < 28) return 'left'
  if (right >= -14 && right < 28) return 'right'
  return 'none'
}
