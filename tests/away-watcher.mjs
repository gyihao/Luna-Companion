// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

// No Electron or real activity source. The counter uses only the test clock.
const source = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/main/away-watcher.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
}).outputFiles[0].contents
const { AwayWatcher } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

function setup(t, patch = {}, initialIdle = 0) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000_000 })
  const options = { awayEnabled: true, awayMinutes: 5, ...patch }
  let activity = Date.now() - initialIdle * 1000
  const events = []
  const power = {
    reads: 0,
    getSystemIdleTime() {
      this.reads++
      if (this.failure === 'throw') throw Error('synthetic')
      return this.failure ?? Math.floor((Date.now() - activity) / 1000)
    },
  }
  const watcher = new AwayWatcher(power, () => options, value => events.push(value))
  watcher.start()
  t.after(() => watcher.stop())
  return {
    watcher, power, events,
    set(patch) { Object.assign(options, patch); watcher.reconfigure() },
    activity(age = 0) { activity = Date.now() - age * 1000 },
    wait(seconds) { for (let i = 0; i < seconds; i++) t.mock.timers.tick(1000) },
  }
}

const away = { away: true }
const present = { away: false }
const short = { away: false, returned: 'short' }
const long = { away: false, returned: 'long' }

test('只按选定时间进入离开，边界前有操作重新计时，返回后只上报一次且不含原始时长', t => {
  const { watcher, power, events, wait, activity } = setup(t)
  watcher.start()
  watcher.reconfigure()
  wait(299)
  assert.equal(power.reads, 30)
  assert.deepEqual(events, [])
  activity()
  wait(300)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, [away])
  const reads = power.reads
  wait(6)
  assert.equal(power.reads, reads + 3)
  activity()
  wait(2)
  wait(30)
  assert.deepEqual(events, [away, short])
})

test('无效阈值回退十分钟，离开跨过半小时只升级下一次回应', t => {
  const { events, wait, activity } = setup(t, { awayMinutes: -1 })
  wait(599)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, [away])
  wait(1200)
  assert.deepEqual(events, [away])
  activity()
  wait(2)
  assert.deepEqual(events, [away, long])
})

test('启动时已经闲置、启用时已有空闲都不把旧活动算作一次离开', t => {
  const { events, power, wait, set, activity } = setup(t, {}, 2200)
  wait(30)
  activity()
  wait(10)
  set({ awayEnabled: false })
  const reads = power.reads
  wait(800)
  assert.equal(power.reads, reads)
  set({ awayEnabled: true })
  wait(20)
  activity()
  wait(10)
  assert.deepEqual(events, [])
  wait(290)
  assert.deepEqual(events, [away])
})

test('暂停期间不采集，恢复或调整阈值只认新一轮，关闭与退出撤销未完成的返回', t => {
  const { watcher, power, events, wait, activity, set } = setup(t, { awayEnabled: false })
  wait(100)
  assert.equal(power.reads, 0)
  activity()
  set({ awayEnabled: true })
  wait(300)
  watcher.setPaused(true)
  watcher.setPaused(true)
  const reads = power.reads
  wait(1800)
  assert.equal(power.reads, reads)
  watcher.setPaused(false)
  wait(10)
  activity()
  wait(300)
  set({ awayMinutes: 15 })
  assert.deepEqual(events, [away, present, away, present])
  activity()
  wait(900)
  set({ awayEnabled: false })
  activity()
  set({ awayEnabled: true, awayMinutes: 30 })
  wait(1800)
  watcher.stop()
  const stopped = power.reads
  activity()
  wait(120)
  assert.equal(power.reads, stopped)
  assert.deepEqual(events, [away, present, away, present, away, present, away, present])
})

test('半小时内再次返回仅解除离开，重开开关不能绕过冷却，期满后恢复', t => {
  const { events, wait, activity, set } = setup(t)
  wait(300)
  activity()
  wait(2)
  set({ awayEnabled: false })
  set({ awayEnabled: true })
  wait(300)
  activity()
  wait(2)
  assert.deepEqual(events, [away, short, away, present])
  wait(1500)
  activity()
  wait(2)
  assert.deepEqual(events, [away, short, away, present, away, short])
})

test('系统读取异常会静默解除，降低重试频率，读数恢复时不补发', t => {
  const { power, events, wait, activity } = setup(t)
  wait(300)
  for (const invalid of ['throw', NaN, -1, 1.5, Infinity]) {
    power.failure = invalid
    const reads = power.reads
    wait(60)
    assert.equal(power.reads, reads + 1)
    assert.deepEqual(events, [away, present])
  }
  delete power.failure
  wait(60)
  activity()
  wait(20)
  assert.deepEqual(events, [away, present])
})

test('跨休眠的长跳时与过期活动都只解除离开，不能延后欢迎', t => {
  const { events, wait, activity } = setup(t)
  wait(300)
  t.mock.timers.setTime(Date.now() + 3_600_000)
  activity()
  t.mock.timers.tick(0)
  wait(300)
  activity(10)
  wait(2)
  activity()
  wait(10)
  assert.deepEqual(events, [away, present, away, present])
})

test('先收到屏蔽状态再启动时零采集，切回屏蔽可同步撤销下一次采样', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000_000 })
  let reads = 0
  const events = []
  const watcher = new AwayWatcher(
    { getSystemIdleTime: () => reads++ * 10 },
    () => ({ awayEnabled: true, awayMinutes: 5 }),
    state => { events.push(state); if (state.away) watcher.setPaused(true) },
  )
  watcher.setPaused(true)
  watcher.start()
  t.mock.timers.tick(600_000)
  assert.equal(reads, 0)
  watcher.setPaused(false)
  for (let i = 0; i < 60; i++) t.mock.timers.tick(10_000)
  assert.equal(reads, 31)
  assert.deepEqual(events, [away, present])
  watcher.stop()
})
