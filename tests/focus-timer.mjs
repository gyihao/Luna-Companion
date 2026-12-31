// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

// No Electron entry, activity source, real timers or user files.
const source = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/main/focus-timer.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
}).outputFiles[0].contents
const { FocusTimer } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const minute = 60_000

function setup(t, patch = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000_000 })
  const watchers = { focusEnabled: true, focusMinutes: 1, restMinutes: 1, ...patch }
  const power = new EventEmitter()
  const updates = []
  const store = {
    saved: null, reads: 0, writes: 0,
    getSettings: () => ({ watchers }),
    readFocusTimer() { this.reads++; return structuredClone(this.saved) },
    saveFocusTimer(next) { this.writes++; this.saved = structuredClone(next) },
  }
  const timer = new FocusTimer(store, event => updates.push(event), power)
  timer.start()
  t.after(() => timer.stop())
  return {
    timer, power, store, updates,
    command: (action, revision = timer.snapshot.revision) => timer.command(action, revision),
    wait: ms => t.mock.timers.tick(ms),
    configure(patch) { Object.assign(watchers, patch); timer.reconfigure() },
    cues: () => updates.flatMap(event => event.cue ? [event.cue] : []),
    listening(expected) {
      for (const name of ['suspend', 'resume']) assert.equal(power.listenerCount(name), Number(expected))
    },
  }
}

test('只走一轮，专注后等手动休息，休息后等手动重开，旧菜单和重复指令无效', t => {
  const { timer, command, store, updates, cues, wait, listening } = setup(t)
  timer.start()
  const idle = timer.snapshot
  for (const action of ['resume', 'pause', 'rest', 'stop', 'unknown']) assert.deepEqual(command(action), idle)
  assert.equal(store.writes, 0)
  const focus = command('start')
  assert.deepEqual(store.saved, { phase: 'focus', deadline: Date.now() + minute })
  assert.deepEqual(command('start'), focus)
  assert.deepEqual(command('pause', idle.revision), focus)
  assert.deepEqual(command('stop', String(focus.revision)), focus)
  listening(true)
  wait(minute - 1)
  assert.equal(timer.snapshot.remainingMs, 1)
  assert.equal(store.writes, 1)
  wait(1)
  listening(false)
  const ready = timer.snapshot
  assert.equal(ready.phase, 'ready')
  assert.equal(updates.at(-1).issuedAt, focus.deadline)
  assert.deepEqual(store.saved, { phase: 'ready' })
  wait(120 * minute)
  assert.deepEqual(command('start'), ready)
  assert.deepEqual(command('rest', focus.revision), ready)
  const rest = command('rest')
  assert.equal(rest.phase, 'rest')
  assert.deepEqual(command('rest'), rest)
  wait(minute)
  wait(120 * minute)
  assert.equal(timer.snapshot.phase, 'finished')
  assert.equal(command('stop').phase, 'finished')
  assert.deepEqual(store.saved, { phase: 'finished' })
  assert.deepEqual(cues(), ['start', 'focusEnd', 'restEnd'])
  assert.equal(updates.length, 4)
  assert.equal(command('start').phase, 'focus')
  assert.equal(command('stop').phase, 'idle')
  assert.equal(store.saved, null)
  wait(minute)
  assert.deepEqual(cues(), ['start', 'focusEnd', 'restEnd', 'start'])
})

test('暂停保留精确余量，调整时长不重置本段，继续、提前结束均不重播', t => {
  const { timer, command, store, cues, wait, configure, listening } = setup(t)
  command('start')
  wait(20_001)
  const paused = command('pause')
  listening(false)
  assert.deepEqual(store.saved, { phase: 'focus', remainingMs: 39_999 })
  configure({ focusMinutes: 2, restMinutes: 3 })
  wait(10 * minute)
  assert.deepEqual(command('pause'), paused)
  assert.equal(command('resume').deadline, Date.now() + 39_999)
  listening(true)
  wait(39_998)
  command('pause')
  wait(minute)
  command('resume')
  wait(1)
  assert.equal(command('rest').remainingMs, 3 * minute)
  wait(30_000)
  command('pause')
  assert.deepEqual(store.saved, { phase: 'rest', remainingMs: 150_000 })
  wait(5 * minute)
  command('resume')
  wait(1_000)
  assert.equal(timer.snapshot.remainingMs, 149_000)
  command('stop')
  wait(3 * minute)
  assert.deepEqual(cues(), ['start', 'focusEnd'])
  assert.equal(command('start').remainingMs, 2 * minute)
})

test('关闭即撤销本轮并解绑，重新开启不恢复；未启用时无读写或订阅', t => {
  const { timer, command, store, cues, wait, configure, listening } = setup(t, { focusEnabled: false })
  assert.equal(command('start').enabled, false)
  assert.equal(store.reads + store.writes, 0)
  listening(false)
  configure({ focusEnabled: true })
  const active = command('start')
  listening(true)
  configure({ focusEnabled: false })
  assert.equal(timer.snapshot.enabled, false)
  assert.equal(store.saved, null)
  listening(false)
  configure({ focusEnabled: true })
  assert.equal(command('pause', active.revision).phase, 'idle')
  wait(minute)
  assert.deepEqual(cues(), ['start'])
  command('start')
  wait(minute)
  assert.equal(command('stop').phase, 'idle')
  assert.equal(store.saved, null)
})

test('休眠跨点和系统迟到只更新阶段，未跨点按原截止时间唤醒', t => {
  const { timer, power, command, cues, wait, listening } = setup(t)
  const focus = command('start')
  power.emit('suspend')
  wait(30_000)
  power.emit('resume')
  assert.equal(timer.snapshot.deadline, focus.deadline)
  assert.equal(timer.snapshot.remainingMs, 30_000)
  listening(true)
  power.emit('suspend')
  wait(30_001)
  power.emit('resume')
  assert.equal(timer.snapshot.phase, 'ready')
  listening(false)
  command('rest')
  wait(100 * minute)
  assert.equal(timer.snapshot.phase, 'finished')
  timer.reconcile()
  assert.deepEqual(cues(), ['start'])
})

test('长计时校时不落盘或广播，提醒沿用原到点时间，迟到超过两秒即放弃', t => {
  const { command, cues, updates, store, wait, listening } = setup(t, { focusMinutes: 25 })
  const focus = command('start')
  for (let i = 0; i < 24; i++) wait(minute)
  listening(true)
  assert.equal(store.writes, 1)
  assert.equal(updates.length, 1)
  wait(minute + 1_500)
  assert.equal(updates.at(-1).issuedAt, focus.deadline)
  command('rest')
  wait(minute + 2_001)
  assert.equal(updates.at(-1).snapshot.phase, 'finished')
  assert.deepEqual(cues(), ['start', 'focusEnd'])
})

test('主进程退出不撤销，重启恢复运行或暂停，跨点只结算当前一段', t => {
  const { timer, command, store, cues, wait, listening } = setup(t)
  const running = command('start')
  timer.stop()
  listening(false)
  wait(3_100)
  timer.start()
  assert.equal(store.writes, 1)
  assert.equal(timer.snapshot.remainingMs, minute - 3_100)
  assert.equal(command('stop', running.revision).phase, 'focus')
  command('pause')
  timer.stop()
  wait(90 * minute)
  timer.start()
  assert.equal(timer.snapshot.paused, true)
  assert.equal(command('resume').remainingMs, minute - 3_100)
  timer.stop()
  wait(90 * minute)
  timer.start()
  assert.equal(timer.snapshot.phase, 'ready')
  assert.deepEqual(store.saved, { phase: 'ready' })
  timer.stop()
  timer.start()
  command('rest')
  timer.stop()
  wait(minute)
  timer.start()
  assert.equal(timer.snapshot.phase, 'finished')
  assert.deepEqual(cues(), ['start'])
})

test('系统时间回拨限制余量，截止后先到的菜单操作不影响下一段', t => {
  const { timer, command, store, cues } = setup(t)
  const start = command('start')
  t.mock.timers.setTime(Date.now() - 120 * minute)
  timer.reconcile()
  assert.equal(timer.snapshot.remainingMs, minute)
  assert.equal(store.saved.deadline, Date.now() + minute)
  t.mock.timers.setTime(start.deadline)
  assert.equal(command('stop').phase, 'ready')
  assert.deepEqual(cues(), ['start'])
})

test('损坏进度不会误触发；磁盘读写失败仍可在内存中完成一轮', t => {
  const { timer, command, store, cues, wait } = setup(t)
  for (const saved of [false, 'focus', { phase: 'rest', remainingMs: -10 },
    { phase: 'focus', deadline: Date.now() + 181 * minute },
    { phase: 'rest', remainingMs: 500, deadline: Date.now() + 500 }]) {
    timer.stop()
    store.saved = saved
    timer.start()
    assert.equal(timer.snapshot.phase, 'idle')
    assert.equal(store.saved, null)
  }
  timer.stop()
  store.readFocusTimer = store.saveFocusTimer = () => { throw Error('synthetic') }
  timer.start()
  assert.equal(command('start').phase, 'focus')
  wait(minute)
  assert.equal(command('rest').phase, 'rest')
  wait(minute)
  assert.equal(timer.snapshot.phase, 'finished')
  assert.deepEqual(cues(), ['start', 'focusEnd', 'restEnd'])
})
