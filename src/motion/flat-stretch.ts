// SPDX-License-Identifier: MPL-2.0
// S01 in upper-art coordinates. Keep the face patch (ending at y=359)
// rigid, and finish the lift before the seated cuffs meet the lap at 831.
const neck = 368, shoulder = 490, waist = 800
const headLift = 2, shoulderLift = 5.6

// Inverse mapping: the paint at screen row y comes from this many rows
// farther down the source. Pointer hits use exactly the same interpolation.
export function flatLift(y: number, stretch: number) {
  if (!stretch || y >= waist) return 0
  if (y <= neck) return headLift * stretch
  if (y <= shoulder)
    return (headLift + (shoulderLift - headLift) * (y - neck) / (shoulder - neck)) * stretch
  return shoulderLift * (waist - y) / (waist - shoulder) * stretch
}

export function drawFlatStretch(c: CanvasRenderingContext2D, image: HTMLImageElement | HTMLCanvasElement,
  width: number, height: number, stretch: number) {
  const scale = ('naturalHeight' in image ? image.naturalHeight : image.height) / height
  // Integer destination edges stay touching at fractional lifts. Sample
  // directly from the existing full or half-size plate, without a copy.
  let top = 0, from = flatLift(0, stretch)
  for (const bottom of [neck, shoulder, waist, height]) {
    const to = bottom + flatLift(bottom, stretch)
    c.drawImage(image, 0, from * scale, width * scale, (to - from) * scale,
      0, top, width, bottom - top)
    top = bottom
    from = to
  }
}
