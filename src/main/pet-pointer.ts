// SPDX-License-Identifier: MPL-2.0
import type { BrowserWindow, Point } from 'electron'

type Actor = Pick<BrowserWindow, 'isDestroyed' | 'isVisible' | 'getBounds' | 'setIgnoreMouseEvents' | 'moveTop'>

// Some fullscreen apps swallow the mousemove forwarded by a click-through
// window. Only send points inside the visible pet window, in local DIP.
// This is a hover fallback, never a mouse hook or synthetic press.
export class PetPointer {
  private timer?: ReturnType<typeof setTimeout>
  private ignoring = true
  private yielding = false
  private last?: Point
  constructor(private readonly win: Actor, private readonly cursor: () => Point,
    private readonly notify: (point: Point | null) => void,
    private readonly allowed: () => boolean, private readonly canRaise: () => boolean) {}

  raise() {
    if (!this.yielding && !this.win.isDestroyed() && this.win.isVisible() && this.canRaise()) this.win.moveTop()
  }

  setYielding(yielding: boolean) {
    if (this.yielding === yielding) return
    this.yielding = yielding
    if (this.win.isDestroyed()) return
    if (yielding) {
      this.ignoring = true
      this.win.setIgnoreMouseEvents(true, { forward: true })
    }
    this.sync()
  }

  input(ignore: boolean) {
    const effective = this.yielding ? true : ignore
    this.ignoring = effective
    this.win.setIgnoreMouseEvents(effective, effective ? { forward: true } : undefined)
    if (!effective) this.raise()
    this.sync()
  }

  stop() {
    clearTimeout(this.timer)
    this.timer = this.last = undefined
  }

  sync() {
    this.stop()
    this.poll()
  }

  private poll = () => {
    if (!this.ignoring || this.win.isDestroyed() || !this.win.isVisible() || !this.allowed()) return
    const cursor = this.cursor()
    const bounds = this.win.getBounds()
    const x = cursor.x - bounds.x, y = cursor.y - bounds.y
    const inside = x >= 0 && y >= 0 && x < bounds.width && y < bounds.height
    if (inside && (x !== this.last?.x || y !== this.last?.y)) {
      this.last = { x, y }
      this.notify(this.last)
    } else if (!inside && this.last) {
      this.last = undefined
      this.notify(null)
    }
    const near = x >= -100 && y >= -100 && x < bounds.width + 100 && y < bounds.height + 100
    this.timer = setTimeout(this.poll, near ? 16 : 60)
  }
}
