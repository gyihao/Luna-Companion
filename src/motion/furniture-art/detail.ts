// SPDX-License-Identifier: MPL-2.0
// Counter the loss of fine ink when the smaller life plates are resampled.
// Filter in source coordinates once, so a moving eyelash always carries
// the same contrast. Leave alpha and the feathered edges of cuts intact.
export function inkTexture(source: HTMLImageElement, radius: number) {
  const { naturalWidth: w, naturalHeight: h } = source
  const tile = document.createElement('canvas')
  tile.width = w
  tile.height = h
  const ctx = tile.getContext('2d', { willReadFrequently: true })
  if (!ctx) return source
  ctx.drawImage(source, 0, 0)
  const pixels = ctx.getImageData(0, 0, w, h)
  const data = pixels.data
  const luma = new Uint8Array(w * h)
  for (let i = 0; i < luma.length; ++i) {
    const j = i * 4
    luma[i] = (data[j] + 2 * data[j + 1] + data[j + 2]) >> 2
  }
  const row = w * radius
  const pad = Math.max(radius, 2)
  for (let y = pad; y < h - pad; ++y) {
    for (let x = pad; x < w - pad; ++x) {
      const i = y * w + x
      let opaque = true
      for (let dy = -2; dy <= 2 && opaque; ++dy) {
        const base = (y + dy) * w + x
        for (let dx = -2; dx <= 2; ++dx) {
          if (data[(base + dx) * 4 + 3] !== 255) { opaque = false; break }
        }
      }
      if (!opaque) continue
      if (radius > 2 && (data[(i - row) * 4 + 3] !== 255 || data[(i + row) * 4 + 3] !== 255 ||
          data[(i - radius) * 4 + 3] !== 255 || data[(i + radius) * 4 + 3] !== 255)) continue
      const j = i * 4
      const mean = (luma[i - radius] + luma[i + radius] + luma[i - row] + luma[i + row]) * .25
      const delta = Math.max(-20, Math.min(0, (luma[i] - mean) * .92))
      data[j] += delta
      data[j + 1] += delta
      data[j + 2] += delta
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return tile
}
