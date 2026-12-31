// SPDX-License-Identifier: MPL-2.0
import type { PoseKey } from './layers'

export type Scene = PoseKey | 'near' | 'gentle'
export function ease(t: number, a: number, b: number) {
  const s = Math.max(0, Math.min(1, (t - a) / (b - a)))
  return s * s * (3 - 2 * s)
}
export function hold(t: number, a: number, b: number, c: number, d: number) {
  return ease(t, a, b) - ease(t, c, d)
}
function blink(t: number, at: number, rest = .055) {
  return hold(t, at - .104, at, at + rest, at + rest + .166)
}

export function gesture(kind: Scene, t: number) {
  const { sin } = Math
  const idle = kind === 'chair'
  const diary = kind === 'write'
  const reading = kind === 'read'
  const entry = kind === 'arrival'
  const time = kind === 'gentle' ? t + 7 : t
  const beat = (a: number, b: number, c: number, d: number) => hold(time, a, b, c, d)
  const phase = diary ? t * 2 * Math.PI / 10.3 : time
  const breath = diary ? -1.12 * sin(3 * phase - .37) + .3 * sin(4 * phase) :
    -1.08 * sin(1.48 * phase - .21)
  let dx = diary ? .64 * sin(2 * phase) + .23 * sin(phase) : .77 * sin(1.28 * time)
  const chestDx = .2 * dx
  let dy = breath, angle = .0036 * sin(1.96 * phase)
  let gx = 0, gy = 0, flush = 0, smile = false, raised = false, scan = 0
  let close = 0
  if (idle || reading) {
    const cycle = t % 9.7
    close = Math.max(blink(cycle, 2.84), blink(cycle, 5.77), blink(cycle, 9.16, .08))
    if (reading) {
      const line = (a: number, b: number) => hold(cycle, a, b, b + .06, b + .26)
      scan = line(.44, 2.19) + line(2.61, 4.40) + line(4.79, 6.53) + line(7.02, 9.04)
      angle -= .009 * scan
      dy += .8 * scan
    } else {
      gx = 1.08 * hold(cycle, 1.74, 1.96, 2.34, 2.68) - 1.1 * hold(cycle, 6.41, 6.83, 7.58, 7.99)
    }
  } else if (kind === 'near') {
    const wait = beat(.56, 1.48, 4.46, 5.53)
    const peek = beat(2.95, 3.30, 4.30, 4.63)
    const rise = beat(4.75, 5.25, 5.5, 5.97)
    close = Math.max(blink(t, .82), beat(1.65, 1.91, 2.82, 3.1), blink(t, 4.84, .13))
    dx -= 1.66 * wait
    dy += 10.1 * wait - 1.58 * peek - 2.38 * rise
    angle += .012 * peek - .068 * wait
    gx = 1.43 * beat(.15, .47, .67, .99) - .42 * wait
    gy = -1.38 * wait - .72 * peek + .49 * rise
    flush = .18 * wait
  } else if (kind === 'gentle') {
    const warm = beat(8.56, 9.42, 12.61, 13.27)
    const nod = beat(9.95, 10.37, 10.83, 11.42)
    const soft = beat(10.05, 10.24, 10.79, 11.03)
    const meet = beat(7.4, 7.7, 8.32, 8.7)
    close = Math.max(blink(t, 1.4), soft, blink(t, 6.55))
    smile = soft > .84
    dx += 1.29 * warm
    dy += .78 * warm + 3.83 * nod
    angle += .044 * warm
    gx = -1.52 * meet + .44 * warm
    gy = .4 * meet + .51 * nod
    flush = .125 * warm
  } else if (diary) {
    raised = t >= 3.22 && t < 5.85
    const watch = beat(6.41, 6.8, 6.96, 7.8)
    close = Math.max(blink(t, 1.1), blink(t, 3.18, .116), blink(t, 5.8, .109), blink(t, 8.67))
    angle = .005 * sin(2 * phase) + .014 * watch
    dy += -3.83 * beat(3.01, 3.56, 5.45, 6.08) - 1.01 * beat(3.21, 3.58, 3.62, 4.08)
      + 1.5 * beat(5.67, 6.08, 6.13, 6.49) - 1.46 * watch
    // The pen stops before the eyes lift. Track the midpoint across the
    // closed-eye cut, then hold the raised painting without an idle overlay.
    const offset = beat(3.02, 3.46, 5.64, 6.06) - Number(raised)
    dx += 12.3 * offset
    dy -= 16.5 * offset
    gx = raised ? 0 : -.39 + .75 * watch
  } else if (entry) {
    const look = 1 - ease(t, .29, .64)
    close = Math.max(look, blink(t, 2.77))
    smile = t < 1
    dy += 4.8 * (1 - ease(t, .2, .76)) - 1.65 * beat(.43, .7, .77, 1.16)
    angle += -.019 * (1 - ease(t, .21, .97)) + .008 * beat(1.95, 2.34, 2.85, 3.65)
    gx = .32 * beat(1.65, 1.90, 2.14, 2.64)
    gy = .48 * (1 - ease(t, .30, .91))
  }
  return { dx, dy, chestDx, angle, gx, gy, close, flush, smile, breath, raised, scan }
}

export type Gesture = ReturnType<typeof gesture>
