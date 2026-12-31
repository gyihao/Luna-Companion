// SPDX-License-Identifier: MPL-2.0
// Normalized around the eye line. Targets only: Behavior owns the 120 Hz
// smoothing, eyelid clock and touch arbitration. No persistent relationship.
const ease = (v: number) => {
  const x = Math.max(0, Math.min(1, v))
  return x * x * (3 - 2 * x)
}
const axis = (x: number) => Math.max(-1, Math.min(1, x))

export class Attention {
  private entered = 0
  private left = -Infinity
  private moved = 0
  private metUntil = -Infinity
  private back = false
  private nodded = false
  private side = 0
  private x = 0
  private y = 0

  reset() {
    this.left = this.metUntil = -Infinity
    this.side = 0
  }

  step(now: number, inside: boolean, x: number, y: number) {
    if (inside) {
      if (this.left !== Infinity) {
        const gap = now - this.left
        // Ignore tiny gaps at the edge of the transparent window.
        if (gap > .16 || this.left - this.entered < .16) {
          this.back = gap > .42 && now <= this.metUntil
          this.nodded = false
          this.entered = this.moved = now
          this.side = 0
          this.x = x
          this.y = y
        }
        this.left = Infinity
      }
      // Count real movement, not a stationary hand trembling a few pixels.
      if (Math.hypot(x - this.x, y - this.y) > .055) {
        this.moved = now
        this.x = x
        this.y = y
      }
      if (Math.abs(x) > .14) this.side = Math.sign(x)
    } else if (this.left === Infinity) {
      this.left = now
    }
    const away = Math.max(0, now - this.left)
    if (away >= 1.85) return
    const age = now - away - this.entered
    const t = age - (this.back ? .09 : .16)
    if (t <= 0) return
    const still = now - away - this.moved
    if (inside && t > .65 && still > .26) this.metUntil = now + 5

    // Find the pointer, then look up from it. Let the head finish turning
    // while the eyes are already meeting Asahi's. Never follow indefinitely.
    const find = ease(t / .09)
    const meet = ease((still - .36) / .77)
    const rest = 1 - ease((still - 3.05) / 1.77)
    if (!rest) return
    const linger = t > .48 ? .34 : .07
    const eyes = find * rest * (1 - ease((away - linger) / .52))
    const head = ease((t - .11) / .25) * rest * (1 - ease((away - linger - .1) / .67))
    const aim = eyes * (1 - .9 * meet)
    const greet = this.back ? ease((t - .18) / .24) * (1 - ease((t - .52) / .48)) : 0
    const settle = ease((t - (this.back ? .04 : .32)) / .45)
    const warm = settle * (.5 + .5 * meet) * rest
    const blink = inside && this.back && !this.nodded && t >= .32
    if (blink) this.nodded = true

    // A little more inclination at the temples, without widening the smile.
    // The upper lid relaxes briefly, then opens into the resting gaze.
    return {
      blink,
      gazeX: axis(this.x * 1.4) * aim,
      gazeY: axis(this.y * 1.08) * aim - .14 * meet * eyes,
      tilt: axis(.79 * this.x + this.side * .26 * meet) * head,
      nod: (.5 * this.y * (1 - meet) + .88 * greet - .29 * meet) * head,
      brow: (this.back ? .49 : .37) * (1 - ease((t - .13) / .32)) * eyes,
      relaxed: ((this.back ? .35 : .29) - .16 * ease((still - 1.1) / .7)) * warm *
        (1 - ease(away / 1.2)),
      smile: (this.back ? .88 : .62) * warm * ease((t - (this.back ? .24 : .58)) / .36) *
        (1 - ease((away - .18) / 1.6)),
    }
  }
}
