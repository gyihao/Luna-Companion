// SPDX-License-Identifier: MPL-2.0
export type BodyZone = 'body' | 'shoulder' | 'hand' | 'hem' | 'shoe'
export type Zone = BodyZone | 'head' | 'cheek' | 'empty'

// The caller has already tested the displayed pixel's alpha. Use the 1086px
// artwork, never the window bounds. Seated poses move the torso, not the floor.
export function bodyZone(x: number, y: number, drop: number, arms: 'rest' | 'held' | 'listening' | 'gesture'): BodyZone {
  if (y >= 1990 && x >= 310 && x <= 695) return 'shoe'
  const v = y - drop
  // M02 raises one hand over the earpiece and rests the other on her lap.
  if (arms === 'listening') {
    if (v >= 225 && v <= 681 && Math.abs(x - (749 - .17 * (v - 225))) < (v < 400 ? 27 : 42)) return 'hand'
    if (v >= 620 && v <= 1160 && Math.abs(x - (366 + .34 * (v - 670))) < 47) return 'hand'
  }
  if (v < 430 || v > 1300) return 'body'

  const held = arms === 'held'
  const shoulder = Math.abs(x - 550)
  if (v < 610 && shoulder >= 103 && shoulder <= (held ? 232 : 203) &&
      ((shoulder - 151) / 99) ** 2 + ((v - 555) / 115) ** 2 < 1) return 'shoulder'

  if (held) {
    // The cover remains a neutral double-click target between the sleeves.
    if ((v >= 610 && v <= 802 && x >= 315 && x < 435) ||
        (v >= 580 && v < 685 && x >= 395 && x <= 482) ||
        (v >= 610 && v <= 825 && x > (v < 700 ? 692 : 620) && x < 800)) return 'hand'
  } else if (arms === 'rest') {
    // Folded arms, including both cuffs and the fingers over the skirt.
    const sleeve = v < 774 ? 696 - .49 * (v - 610) : 616 - .94 * (v - 774)
    if ((v >= 610 && v <= 1225 && Math.abs(x - (410 - .055 * (v - 650))) < 38) ||
        (v >= 610 && v <= 1050 && Math.abs(x - sleeve) < 53)) return 'hand'
  }

  // Follow the higher front pleat and the two lower sides on the stool.
  const distance = Math.abs(x - 514)
  if (drop) {
    if (distance < 135) return v >= 1020 && v <= 1110 ? 'hem' : 'body'
    if (distance < 354 && v >= 1095 && v <= 1270) return 'hem'
  } else if (distance < 374 && v >= 1110 && v <= 1300 - .00065 * distance * distance) {
    return 'hem'
  }
  return 'body'
}

export function bodyTarget(zone: Zone): zone is BodyZone {
  return zone !== 'empty' && zone !== 'head' && zone !== 'cheek'
}
