// SPDX-License-Identifier: MPL-2.0
import type { BrowserWindow as BrowserWindowType, IpcMainEvent, Screen } from 'electron'
import type { AsahiTossDone, AsahiTossMessage, AsahiTossStart } from '../shared/types'
import { fromAppWindow, loadAppWindow } from './window-security'

export interface AsahiTossControllerOptions {
  BrowserWindow: typeof BrowserWindowType
  screen: Screen
  preloadPath: string
  rendererFile: string
  devServerUrl?: string
  getOwnerWindow: () => BrowserWindowType | null
  onDone: (done: AsahiTossDone) => void
  onCancelled?: (tossId: number) => void
}

export class AsahiTossController {
  private win: BrowserWindowType | null = null
  private ready = false
  private active?: Pick<AsahiTossStart, 'slot' | 'tossId'>
  private pending: AsahiTossMessage[] = []
  private startup?: ReturnType<typeof setTimeout>
  private idle?: ReturnType<typeof setTimeout>
  private workArea = { x: 0, y: 0, width: 1280, height: 720 }

  constructor(private readonly opts: AsahiTossControllerOptions) {}

  private ensureWindow(): BrowserWindowType {
    if (this.win && !this.win.isDestroyed()) return this.win
    const { BrowserWindow, preloadPath, rendererFile, devServerUrl } = this.opts
    const win = new BrowserWindow({
      x: this.workArea.x,
      y: this.workArea.y,
      width: this.workArea.width,
      height: this.workArea.height,
      frame: false,
      transparent: true,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      resizable: false,
      show: false,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    win.setIgnoreMouseEvents(true)
    this.ready = false
    this.pending = []
    const failed = () => {
      if (this.win === win) this.destroy()
    }
    win.webContents.once('render-process-gone', failed)
    win.webContents.on('did-fail-load', (_event, _code, _message, _url, mainFrame) => {
      if (mainFrame) failed()
    })
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
        this.destroy()
      }
    })
    this.win = win
    // did-finish-load may precede the dynamic import and React subscription.
    this.startup = setTimeout(failed, 10_000)
    this.startup.unref()
    loadAppWindow(win, rendererFile, devServerUrl, { overlay: 'asahi-toss' })
    return win
  }

  handleReady(event: IpcMainEvent) {
    if (this.ready || !fromAppWindow(event, this.win)) return
    clearTimeout(this.startup)
    this.startup = undefined
    this.ready = true
    for (const message of this.pending) this.send(message)
    this.pending = []
  }

  private hide() {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.hide()
    // Consecutive throws share a warm window. Retire its renderer after a pause.
    clearTimeout(this.idle)
    this.idle = setTimeout(() => {
      if (this.win === win && !this.active) this.destroy()
    }, 30_000)
    this.idle.unref()
  }

  private resolveWorkArea(screenX?: number, screenY?: number) {
    const owner = this.opts.getOwnerWindow()
    if (owner && !owner.isDestroyed()) {
      const display = this.opts.screen.getDisplayMatching(owner.getBounds())
      return display.workArea
    }
    if (screenX !== undefined && screenY !== undefined) {
      return this.opts.screen.getDisplayNearestPoint({ x: Math.round(screenX), y: Math.round(screenY) }).workArea
    }
    return this.opts.screen.getPrimaryDisplay().workArea
  }

  private send(msg: AsahiTossMessage) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    if (!this.ready) {
      // Preserve a short trail for release velocity and shake detection even
      // on a cold start. A single final coordinate loses changes of direction.
      if (msg.type === 'move') {
        const first = this.pending.findIndex(item => item.type === 'move')
        if (first >= 0 && this.pending.length >= 18) this.pending.splice(first, 1)
      } else if (msg.type !== 'start') this.pending = this.pending.filter(item => item.type !== msg.type)
      this.pending.push(msg)
      return
    }
    win.webContents.send('luna:asahi-toss-message', msg)
  }

  start(payload: AsahiTossStart) {
    const at = performance.now()
    if (!Number.isSafeInteger(payload.tossId) || payload.tossId <= 0 ||
        !Number.isSafeInteger(payload.slot) || payload.slot < 0 || payload.slot > 2 ||
        !['focus', 'effort', 'happy', 'blink', 'dizzy', 'grab'].includes(payload.face) ||
        ![payload.screenX, payload.screenY, payload.returnX, payload.returnY, payload.scale].every(Number.isFinite) ||
        payload.scale <= 0 || payload.scale > 4) return
    if (this.active) this.cancel()
    clearTimeout(this.idle)
    this.idle = undefined
    this.active = { slot: payload.slot, tossId: payload.tossId }
    this.workArea = this.resolveWorkArea(payload.screenX, payload.screenY)
    const win = this.ensureWindow()
    win.setBounds(this.workArea)
    win.setIgnoreMouseEvents(true)
    win.setAlwaysOnTop(true, 'screen-saver')
    if (!win.isVisible()) win.showInactive()
    this.send({
      type: 'start', at,
      slot: payload.slot,
      tossId: payload.tossId,
      screenX: payload.screenX - this.workArea.x,
      screenY: payload.screenY - this.workArea.y,
      scale: payload.scale,
      face: payload.face,
      returnX: payload.returnX - this.workArea.x,
      returnY: payload.returnY - this.workArea.y,
    })
  }

  move(screenX: number, screenY: number) {
    if (!this.active || !Number.isFinite(screenX) || !Number.isFinite(screenY)) return
    this.send({
      type: 'move', at: performance.now(),
      screenX: screenX - this.workArea.x,
      screenY: screenY - this.workArea.y,
    })
  }

  release() {
    if (this.active) this.send({ type: 'release', at: performance.now() })
  }

  updateTarget(returnX: number, returnY: number) {
    if (!this.active || !Number.isFinite(returnX) || !Number.isFinite(returnY)) return
    this.send({
      type: 'target',
      returnX: returnX - this.workArea.x,
      returnY: returnY - this.workArea.y,
    })
  }

  cancel() {
    if (!this.active) return
    const { tossId } = this.active
    this.active = undefined
    this.pending = []
    if (this.ready) this.send({ type: 'cancel' })
    this.hide()
    this.opts.onCancelled?.(tossId)
  }

  handleDone(event: IpcMainEvent, done: AsahiTossDone) {
    if (!this.ready || !fromAppWindow(event, this.win) || !this.active ||
        done?.slot !== this.active.slot || done.tossId !== this.active.tossId ||
        !Number.isFinite(done.returnX) || !Number.isFinite(done.returnY) ||
        typeof done.landed !== 'boolean' || typeof done.dizzy !== 'boolean') return
    this.active = undefined
    this.hide()
    this.opts.onDone({
      slot: done.slot, tossId: done.tossId, landed: done.landed, dizzy: done.dizzy,
      returnX: done.returnX + this.workArea.x,
      returnY: done.returnY + this.workArea.y,
    })
  }

  destroy() {
    clearTimeout(this.startup)
    clearTimeout(this.idle)
    this.startup = this.idle = undefined
    const win = this.win, active = this.active
    this.active = undefined
    this.win = null
    this.ready = false
    this.pending = []
    if (win && !win.isDestroyed()) win.destroy()
    if (active) this.opts.onCancelled?.(active.tossId)
  }
}
