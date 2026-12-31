// SPDX-License-Identifier: MPL-2.0
import type { Framing, LunaSettings, PanelSide, WindowBoundsInfo } from './types'

const frame = 310 / 400
const fullFrame = 1086 / 2240 + .025
const sides = 14
const panel = 396 + 2 * sides + 14
const stageBubbleRoom = 220
const defaultBubbleNeed = 196
const bubbleHysteresis = 14
const floor = 6
const margins = 12 + floor
const timerSlot = 34 + 8 // .luna-mini-timer height and gap to the crown
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

type Sizes = Pick<LunaSettings['appearance'], 'framing' | 'petScale' | 'fullScale'>
export const minScale = .65
export const maxScale = (framing?: Framing) => framing === 'full' ? 1.6 : 1.4
const bounded = (value: number, framing?: Framing) =>
  clamp(Number(value) || 1, minScale, maxScale(framing))
export function activeScale(a: Sizes, framing = a.framing) {
  return bounded(framing === 'full' ? a.fullScale ?? a.petScale : a.petScale, framing)
}
export function normalizeScales(a: Sizes) {
  const petScale = activeScale(a, 'close')
  // Copy the old setting once. Future edits belong to just the selected crop.
  return { petScale, fullScale: bounded(a.fullScale ?? petScale, 'full') }
}
export function scalePresets(framing?: Framing) {
  const sizes = [{label:'标准', scale:1}, {label:'小巧', scale:400/520}]
  if (framing === 'full') sizes.push(
    {label:'舒适', scale:1.2}, {label:'推荐', scale:1.35}, {label:'特大', scale:1.6})
  return sizes
}
export const standardHeight = (framing?: Framing) => framing === 'full' ? 600 : 520
const targetHeight = (scale: number, framing?: Framing) =>
  Math.round(standardHeight(framing) * bounded(scale, framing))

// Let a bubble use surplus space above the actor based on actual rendered box
// height (with hysteresis to prevent side-flipping jitter near the threshold).
export function bubblePlacement(
  height: number,
  actorHeight: number,
  headDrop = 0,
  neededHeight = defaultBubbleNeed,
  previous?: 'above' | 'side',
  clippedTop = 0,
): 'above' | 'side' {
  const available = height - clippedTop - actorHeight + headDrop - 16
  // Hysteresis cannot spend room which is outside the monitor.
  if (clippedTop > 0 && available < neededHeight) return 'side'
  if (previous === 'above') return available >= neededHeight - bubbleHysteresis ? 'above' : 'side'
  if (previous === 'side') return available >= neededHeight + bubbleHysteresis ? 'above' : 'side'
  return available >= neededHeight ? 'above' : 'side'
}

export function stagePlacement(bounds: WindowBoundsInfo) {
  const area = bounds.workArea
  return {
    clippedTop: Math.max(0, area.y - bounds.y),
    side: bounds.x + bounds.width / 2 >= area.x + area.width / 2 ? 'left' : 'right',
  } as const
}

// The figure and its drop share the same baseline. A transparent part of
// the window may extend above the monitor after the user drags Luna.
export function timerPlacement(height: number, actorHeight: number, headDrop: number, clippedTop: number) {
  const room = height - floor - actorHeight + headDrop - clippedTop
  const side = room < timerSlot + 6
  return {
    side,
    top: Math.max(0, 8 - room),
    // The usual hysteresis must never move a speech bubble off the screen.
    bubbleHeight: height - clippedTop - timerSlot - bubbleHysteresis,
  }
}

export function stageSize(scale: number, area: {width:number; height:number}, framing?: Framing) {
  const slot = targetHeight(scale) * frame
  return {
    width: Math.min(area.width, Math.max(860, panel + Math.ceil(slot))),
    height: Math.min(area.height, Math.max(680, targetHeight(scale, framing) + stageBubbleRoom)),
  }
}

export function fitActor(scale: number, width: number, height: number, framing?: Framing) {
  const slot = Math.min(width - 2*sides, Math.max(232, width - panel))
  const widthCap = slot / (framing === 'full' ? fullFrame : frame)
  return Math.max(1, Math.floor(Math.min(targetHeight(scale, framing), height - margins, widthCap)))
}

export function actorSlot(closeHeight: number) {
  return closeHeight * frame
}

// Share one horizontal anchor between the avatar and the dock.
// On a narrow display the full body can fit a taller drawing in this slot.
export function actorWidth(scale: number, width: number, height: number, framing?: Framing) {
  const close = actorSlot(fitActor(scale, width, height))
  return framing === 'full' ? Math.max(close, fullFrame * fitActor(scale, width, height, framing)) : close
}

export function actorInset(scale: number, width: number, height: number, framing?: Framing) {
  return sides + actorWidth(scale, width, height, framing) / 2
}

// Keep the floor fixed. At the upper edge, give the renderer less headroom
// for the figure rather than pushing the heels down to fit a taller window.
export function resizeStage(bounds: WindowBoundsInfo, scale: number, framing?: Framing,
                            from?: { appearance: Sizes; side: PanelSide }) {
  const {x, y, width, height, workArea: area} = bounds
  const size = stageSize(scale, area, framing)
  const bottom = clamp(y + height, area.y + Math.min(area.height, 680), area.y + area.height)
  size.height = Math.min(size.height, bottom - area.y)
  let origin = x + (x + width / 2 >= area.x + area.width / 2 ? width - size.width : 0)
  if (from) {
    const oldInset = actorInset(activeScale(from.appearance), width, height, from.appearance.framing)
    const newInset = actorInset(scale, size.width, size.height, framing)
    origin = Math.round(x + (from.side === 'left'
      ? width - oldInset - size.width + newInset
      : oldInset - newInset))
  }
  return {
    ...size, x: clamp(origin, area.x, area.x + area.width - size.width),
    y: bottom - size.height,
  }
}

// Panels change sides around the character, not the transparent window's
// center. Clamp the visible body column inside workArea rather than locking
// the oversized transparent panel/bubble margins inside workArea.
export function settleStage(bounds: WindowBoundsInfo, pet: {left:number; width:number}, peek: boolean) {
  const { x, y, width, height, workArea: area } = bounds
  const center = x + pet.left + pet.width / 2
  const side = center >= area.x + area.width / 2 ? 'left' : 'right'
  const offset = sides + pet.width / 2
  const edge = peek && center < area.x + offset + 14 ? 'left'
    : peek && center > area.x + area.width - offset - 14 ? 'right' : 'none'
  const rawX = Math.round(center - (side === 'left' ? width - offset : offset))
  // Keep the visible pet column [petLeft, petLeft + pet.width] inside workArea
  // (keeping its 14px side margin on the edge), while letting empty panel/bubble
  // lanes overhang rather than locking horizontal/vertical drag travel.
  const petLeftInWin = side === 'left' ? width - sides - pet.width : sides
  const minX = side === 'right' ? area.x : area.x - petLeftInWin
  const maxX = side === 'left' ? area.x + area.width - width : area.x + area.width - petLeftInWin - pet.width
  // Allow transparent headroom above Luna to extend past top edge while keeping
  // Luna's visible height reachable and feet within workArea bottom.
  const minY = area.y - Math.max(0, Math.min(stageBubbleRoom, height - 240))
  const maxY = area.y + area.height - Math.min(height, Math.max(240, area.height))
  return {
    side, edge,
    x: clamp(rawX, Math.min(minX, maxX), Math.max(minX, maxX)),
    y: clamp(y, Math.min(minY, maxY), Math.max(minY, maxY)),
  } as const
}
