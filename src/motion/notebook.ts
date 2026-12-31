// SPDX-License-Identifier: MPL-2.0
/** 手账各段用同一条取放路径。时间均由 Behavior 的固定时步推进。 */
export type TaskEvent = 'work' | 'done' | 'cancel' | 'error' | 'unknown'
export interface BookPose {
  result: 'working' | Exclude<TaskEvent, 'work'>
  lift: number
  open: number
  grip: number
  contact: number
  /** 纸面局部坐标，原稿像素。笔尖接触纸面时的偏移。 */
  x: number
  y: number
  /** Paper-space line and the extent of the strokes already laid down. */
  row: number
  ink: number
}

const unit = (t: number) => Math.min(1, Math.max(0, t))
function ease(t: number) {
  const u = unit(t)
  return u * u * (3 - 2 * u)
}
// 双手分开后留 2.16 秒托起手账、0.84 秒翻开、0.90 秒抽笔。收本原路逆放。
const reach = 0.42, lifted = 2.58, opened = 3.42, ready = 4.32
const lower = 0.28, written = 1.81, raise = 0.225, cycle = 2.95
// 笔画有回锋和短停。换行时等笔离纸再移回行首。
export const strokes = [
  [-14, -2], [-9, -3], [-13, 0], [-7, -1], [-9, 2], [-5, 1], [-5, 1],
  [-3, -2], [1, -3], [-1, 0], [0, 2], [4, -1], [5, 1], [6, 1],
  [8, -2], [12, -3], [9, 1], [14, 0], [13, 2], [17, -1], [20, 1],
] as const

export class Notebook {
  static readonly openingBlink = lifted + 0.7 * (opened - lifted)
  readonly book: BookPose = { result: 'working', lift: 0, open: 0, grip: 0, contact: 0, x: 0, y: 0, row: 0, ink: 0 }
  private entry = 0
  private line = -0.56
  private depth = 0
  private pause = 0
  private resume = 0
  private finale = 0
  private shared = false
  private atInterruption = 0
  private shareAt = 0
  private closeAt = 0

  finish(result: Exclude<TaskEvent, 'work'>, reacting: boolean) {
    this.book.result = result
    this.shared = reacting || this.pause > 0 || this.resume > 0
    this.atInterruption = this.entry >= reach ? 1 : ease((this.entry - 0.04) / 0.45)
    this.shareAt = this.entry >= ready && !this.shared ? 1.18 : 0
    this.closeAt = result === 'cancel' || result === 'unknown' ? 0.52 : result === 'error' ? 1.68
      : this.shared ? 1 : this.shareAt ? 2.42 : this.entry <= reach ? 1.47 : 0.72
    this.resume = 0
  }

  private movePen() {
    const u = unit((this.line - lower) / (written - lower)) * (strokes.length - 1)
    const from = Math.min(Math.floor(u), strokes.length - 2)
    const a = strokes[from], b = strokes[from + 1]
    const turn = ease((this.line - written - raise - 0.12) / 0.54)
    const amount = ease(u - from)
    const start = ease((this.line + 0.56) / 0.46)
    const point = (i: number) =>
      ((1 - turn) * (a[i] + amount * (b[i] - a[i])) + turn * strokes[0][i]) * start
    this.book.x = point(0)
    this.book.y = point(1)
    if (this.line >= written + raise) this.book.row = 1
    if (this.depth === 1) this.book.ink = Math.max(this.book.ink, this.book.row * (strokes.length - 1) + u)
  }

  advance(h: number, reacting: boolean) {
    const b = this.book
    const working = b.result === 'working'
    const target = () => unit(Math.min(this.line / lower, (written + raise - this.line) / raise))
    const wasPaused = this.pause > 0
    this.pause = reacting ? this.pause + h : 0
    if (working && !reacting) {
      if (wasPaused) this.resume = 0.16
      if (this.resume > 0) this.resume = Math.max(0, this.resume - h)
      // 恢复时先回到原有笔高，再让笔画时间继续。停笔和离纸不改变落点。
      else if (this.depth < target()) this.depth = Math.min(target(), this.depth + h / lower)
      else if (this.entry < ready) this.entry = Math.min(ready, this.entry + h)
      else {
        this.line = (this.line + h) % cycle
        this.depth = target()
        this.movePen()
      }
    } else {
      // 若原本已写完一行，打断时的提笔就是这行的收势。回来直接换行。
      if (working && this.line > written && this.line < written + raise) this.line = written + raise
      this.depth = Math.max(0, this.depth - h / raise)
    }
    b.contact = ease(this.depth)

    // 尽早完成时只退回已经走过的路径。抬眸期间收到结果，松手后直接收尾。
    if (b.result === 'done' && reacting && !this.shared && this.finale <= this.closeAt) {
      this.atInterruption = 1 - ease((this.finale - this.shareAt) / 0.32)
      this.shared = true
      this.shareAt = 0
      this.closeAt = Math.min(this.closeAt, this.finale + 1)
    }
    const pauseBeforeClose = this.closeAt
    if (!working && !reacting) {
      this.finale += h
      if (this.finale > pauseBeforeClose) {
        this.entry -= h
        if (this.entry <= reach) return undefined
      }
    }
    const t = this.entry
    // 腕部路径自身已经在首尾减速。保留中段取本、绕过裙边的时间。
    const travel = unit((t - reach) / (lifted - reach))
    b.lift = travel + 0.38 * (ease(travel) - travel)
    b.open = ease((t - lifted) / (opened - lifted))
    b.grip = ease((t - opened) / (ready - opened))
    if (!working && !b.grip) b.x = b.y = 0

    const answer = ease((this.pause - raise) / 0.21)
    let page = ease((t - 0.04) / 0.45)
    let smile = -0.18 * page, brow = 0
    let state = t < reach ? '垂眸' : t < lifted ? '取出手账' : t < opened ? '翻开手账'
      : t < ready ? '执笔' : this.resume > 0 ? '找回原行' : this.depth < target() ? '重新落笔'
      : !b.contact ? '阅读' : this.depth === 1 ? '书写' : this.line > written ? '提笔' : '落笔'
    let guardBlink = false
    if (!working) {
      const f = this.finale
      const closing = f > pauseBeforeClose
      if (b.result === 'done') {
        const share = this.shareAt
        // Upon sharing, touching the crown again must not cause another
        // downward glance. Keep an unfinished lift only for the first hold.
        if (!reacting && this.shared) this.atInterruption = 0
        page *= this.shared ? this.atInterruption * (1 - answer) : 1 - ease((f - share) / 0.32)
        smile = this.shared ? 0.39 : 0.54 * ease((f - (share ? 0.30 : 0)) / (share ? 0.58 : 0.38)) - 0.05
        smile *= 1 - ease((f - pauseBeforeClose + 0.26) / 0.66)
        state = f < share ? '想通了' : '分享答案'
        guardBlink = f < pauseBeforeClose - 0.25
      } else if (b.result === 'error') {
        smile = -0.54
        brow = -0.36
        state = '停笔检查'
      } else {
        smile = -0.12
        state = b.result === 'unknown' ? '状态不明' : '已取消'
      }
      if (closing) {
        state = t > opened ? '收笔' : t > lifted ? '合起手账' : '放回手账'
        const hand = ease((t - reach) / 0.65)
        page = b.result === 'done' ? 0.6 * ease((f - pauseBeforeClose) / 0.46) * hand : hand
        smile *= hand
        brow *= hand
      }
    }
    return {
      state, page, smile, brow, guardBlink, pause: this.pause,
      // 停笔在先。笔尖完全离纸再让眼睛转向来人。
      answer,
      // Follow the book around the hip, then the nib on the near leaf.
      gazeX: (-0.08 + b.x * 0.006 + 0.54 * ease((b.lift - 0.05) / 0.32) *
        (1 - ease((b.lift - 0.62) / 0.38))) * page,
    }
  }
}
