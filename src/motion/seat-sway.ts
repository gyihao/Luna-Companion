// SPDX-License-Identifier: MPL-2.0
// The preceding and following poses share the neutral waist. Let the body
// settle a fraction ahead of the head when she leans in or finishes a nod.
type Stop = [number, number]
const rest: Stop[] = [[0,0],[2.12,.95],[4.39,.10],[6.98,-.86],[9.7,0]]
const folded: Stop[] = [[0,0],[2.62,-.84],[4.89,-.19],[7.42,.78],[9.7,0]]
const ask: Stop[] = [[0,0],[1.82,-.82],[2.57,-.72],[4.3,.52],[6,0]]
const warm: Stop[] = [[0,0],[1.07,-.25],[3.35,.89],[4.51,.66],[6.27,-.09],[7,0]]
function sample(stops: Stop[], t: number) {
  for (let i=1; i<stops.length; ++i) {
    const [a,start] = stops[i-1], [b,end] = stops[i]
    if (t>b) continue
    const s = (t-a)/(b-a)
    return start+(end-start)*s*s*(3-2*s)
  }
  return 0
}

export function sway(kind: string, t: number) {
  const time = Math.max(0, t)
  const weight = kind === 'near' ? sample(ask, time) :
    kind === 'gentle' ? sample(warm, time) :
    kind === 'cross' ? sample(folded, time%9.7) :
    kind === 'chair' || kind === 'sit' ? sample(rest, time%9.7) : 0
  const angle = .0156 * weight
  // The pivot used by the stage is the cushion at y850. Compensate at
  // the waist (y625) to avoid sliding either cuff across the other.
  return { dx: -225 * Math.sin(angle), dy: .46 * weight*weight, angle }
}


// Existing soft stools have different pivots in Canvas and WebGL. Match
// the approved excursion at the eyes, without doubling the idle balance.
export class SeatedBalance {
  private elapsed = 0
  private seat?: 'sit' | 'cross'
  private mix = 0
  private last = 0

  step(dt: number, seat: 'sit' | 'cross' | undefined, resting: boolean, base: number,
       software: boolean, pivot: number, height: number) {
    if (seat !== this.seat || !seat) {
      this.seat = seat
      this.elapsed = this.mix = this.last = 0
    }
    if (!seat) return base
    const step = dt > 0 && dt < .5 ? dt : 0
    this.mix = Math.min(1, Math.max(0, this.mix + (resting ? 1 : -1) * step / .38))
    if (!this.mix) {
      this.elapsed = 0
      return base
    }
    if (resting) {
      this.elapsed = (this.elapsed + step) % 9.7
      const { angle, dx } = sway(seat, this.elapsed)
      const shift = (dx + Math.sin(angle) * (850 - 294)) * (450 / 685)
      const span = (810 / height) * (software ? .0045 : .0026) * (pivot - 265)
      this.last = span > 0 ? shift / span : 0
    }
    const u = this.mix
    return base + (this.last - base) * u * u * (3 - 2 * u)
  }
}
