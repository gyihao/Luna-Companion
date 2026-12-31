// SPDX-License-Identifier: MPL-2.0
import { EventEmitter } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

// Compile only the state and care sources. No Electron import or live power events.
const bundle = buildSync({
  stdin: {
    contents: 'export * from "./desktop-quiet"; export * from "./watchers/clockCare"',
    resolveDir: fileURLToPath(new URL('../src/main/', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'node',
}).outputFiles[0].contents
const { DesktopQuietWatcher, ClockCareWatcher } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'))

function setup(t, settings = {}, initial = 'active') {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const power = new EventEmitter()
  power.status = initial
  power.reads = 0
  power.getSystemIdleState = () => {
    power.reads++
    if (power.status === 'error') throw Error('会话不可用')
    return power.status
  }
  const sent = []
  const watcher = new DesktopQuietWatcher(power, () => settings, event => sent.push(event))
  const set = patch => { Object.assign(settings, patch); watcher.reconfigure() }
  const check = (revision, manual, locked, suspended) => {
    assert.deepEqual(watcher.snapshot, { revision, manual, locked, suspended })
    assert.equal(sent.length, revision)
    if (revision) assert.deepEqual(sent.at(-1), watcher.snapshot)
  }
  watcher.start()
  t.after(() => watcher.stop())
  return { power, watcher, sent, set, check }
}

test('旧设置默认感知锁屏，首次快照反映实际状态，重复注册和重复事件不重复发送', t => {
  const { power, watcher, check, sent } = setup(t, {}, 'locked')
  check(1, false, true, false)
  watcher.start()
  assert.equal(power.reads, 1)
  for (const type of ['lock-screen', 'unlock-screen', 'suspend', 'resume'])
    assert.equal(power.listenerCount(type), 1)
  power.emit('lock-screen')
  power.emit('unlock-screen')
  power.emit('unlock-screen')
  check(2, false, false, false)
  assert.deepEqual(sent[0], { revision: 1, manual: false, locked: true, suspended: false })
})

test('自动感知关闭后无采集，手动安静独立生效，重启感知只按当前状态更新一次', t => {
  const { power, watcher, set, check } = setup(t, { lockQuietEnabled: false, quietMode: true }, 'locked')
  check(1, true, false, false)
  assert.equal(power.reads, 0)
  assert.deepEqual(power.eventNames(), [])
  set({ lockQuietEnabled: true, quietMode: false })
  check(2, false, true, false)
  power.emit('suspend')
  set({ lockQuietEnabled: false, quietMode: true })
  check(4, true, false, false)
  assert.deepEqual(power.eventNames(), [])
  power.emit('resume')
  power.emit('unlock-screen')
  set({ quietMode: false })
  check(5, false, false, false)
  assert.equal(power.reads, 1)
  power.status = 'active'
  set({ lockQuietEnabled: true })
  check(5, false, false, false)
  assert.equal(power.reads, 2)
  watcher.stop()
  watcher.reconfigure()
  assert.deepEqual(power.eventNames(), [])
})

test('手动、锁屏、休眠互不覆盖，解锁早于唤醒也不能提前恢复', t => {
  const { power, set, check } = setup(t)
  check(0, false, false, false)
  power.emit('lock-screen')
  power.emit('suspend')
  power.emit('suspend')
  set({ quietMode: true })
  check(3, true, true, true)
  power.emit('unlock-screen')
  check(4, true, false, true)
  power.emit('resume')
  power.emit('resume')
  t.mock.timers.tick(400)
  check(5, true, false, false)
  set({ quietMode: false })
  check(6, false, false, false)
})

test('唤醒早于锁屏，迟到的系统确认优先，撤销旧重查', t => {
  const { power, check } = setup(t)
  power.emit('suspend')
  power.emit('resume')
  t.mock.timers.tick(100)
  check(1, false, false, true)
  power.emit('lock-screen')
  check(2, false, true, false)
  t.mock.timers.tick(3000)
  assert.equal(power.reads, 2)
  check(2, false, true, false)
  power.emit('unlock-screen')
  check(3, false, false, false)
})

test('唤醒重查确认仍在锁屏，漏掉解锁时凭稳定的系统状态恢复', t => {
  const { power, check } = setup(t)
  power.emit('suspend')
  power.status = 'locked'
  power.emit('resume')
  check(2, false, true, false)
  power.emit('suspend')
  power.status = 'unknown'
  power.emit('resume')
  check(3, false, true, true)
  power.status = 'idle'
  t.mock.timers.tick(400)
  check(4, false, false, false)
})

test('异常和未知均不当作解锁，无常驻轮询，显式解锁或关闭自动均有出口', t => {
  const { power, check, set } = setup(t)
  power.emit('suspend')
  power.status = 'error'
  power.emit('resume')
  power.status = 'unknown'
  t.mock.timers.tick(400)
  t.mock.timers.tick(1500)
  t.mock.timers.tick(60_000)
  check(1, false, false, true)
  assert.equal(power.reads, 4)
  power.emit('unlock-screen')
  check(2, false, false, false)
  power.emit('suspend')
  power.emit('resume')
  set({ lockQuietEnabled: false })
  check(4, false, false, false)
  assert.equal(power.reads, 5)
  t.mock.timers.tick(3000)
  assert.equal(power.reads, 5)
})

test('连续休眠或退出时取消上轮重查，保留其他系统订阅', t => {
  const { power, watcher, check } = setup(t)
  power.on('suspend', () => {})
  power.emit('suspend')
  power.emit('resume')
  power.emit('suspend')
  t.mock.timers.tick(3000)
  check(1, false, false, true)
  assert.equal(power.reads, 2)
  power.emit('resume')
  watcher.stop()
  t.mock.timers.tick(3000)
  assert.equal(power.reads, 3)
  assert.deepEqual(power.eventNames(), ['suspend'])
  assert.equal(power.listenerCount('suspend'), 1)
})

function careAt(t, hour, minute, breakReminderMinutes) {
  t.mock.timers.enable({
    apis: ['setTimeout', 'setInterval', 'Date'],
    now: new Date(2026, 11, 20, hour, minute).getTime(),
  })
  const power = new EventEmitter()
  power.getSystemIdleState = () => 'active'
  const watchers = { clockCareEnabled: true, lateNightHour: 23, breakReminderMinutes }
  const events = []
  const care = new ClockCareWatcher({ publish: event => events.push(event.title) },
    () => ({ watchers, persona: { userTitle: '朝日' } }))
  const quiet = new DesktopQuietWatcher(power, () => watchers, state => care.setQuiet(state))
  quiet.start()
  care.start()
  t.after(() => { care.stop(); quiet.stop() })
  return {
    events, power, care,
    wait: minutes => t.mock.timers.tick(minutes * 60_000),
    manual(value) { watchers.quietMode = value; quiet.reconfigure() },
    foreground(mode) { care.setQuiet({ ...quiet.snapshot, foreground: mode }) },
    away(value) { care.setQuiet({ ...quiet.snapshot, away: value }) },
  }
}

test('番茄钟覆盖午间与久坐到点，两种触发顺序均不重复，休息后重新计时', t => {
  const { events, care, wait } = careAt(t, 10, 59, 2)
  const phase = phase => care.setFocus({ phase, enabled: true, paused: false })
  phase('focus')
  wait(2)
  phase('ready')
  wait(1)
  phase('rest')
  wait(3)
  phase('finished')
  wait(1)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, ['小憩提醒'])
})

test('专注暂停后让出关怀，提前结束不计作休息，深夜不补发', t => {
  const { events, care, wait } = careAt(t, 22, 59, 4)
  const phase = (phase, paused = false) => care.setFocus({ phase, enabled: true, paused })
  phase('focus')
  wait(2)
  phase('focus', true)
  wait(1)
  phase('focus')
  phase('idle')
  wait(1)
  assert.deepEqual(events, ['小憩提醒'])
})

test('手动安静跨时段不入最近事件，解除不补问候，未到期的休息计时仍继续', t => {
  const { events, manual, wait } = careAt(t, 10, 59, 5)
  manual(true)
  wait(2)
  manual(false)
  wait(2)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, ['小憩提醒'])
  manual(true)
  wait(8)
  manual(false)
  wait(1)
  assert.deepEqual(events, ['小憩提醒'])
})

test('离开跨过时段，回来后重算久坐时间，不在刚坐下时催休息', t => {
  const { events, away, wait } = careAt(t, 10, 54, 10)
  wait(5)
  away(true)
  wait(32)
  away(false)
  wait(9)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, ['小憩提醒'])
})

test('前台安静和退场连续切换，跨时段不补问候或提醒，下一次到期正常关怀', t => {
  const { events, foreground, wait } = careAt(t, 10, 59, 5)
  foreground('quiet')
  wait(2)
  foreground('hide')
  wait(4)
  foreground(undefined)
  wait(4)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, ['小憩提醒'])
})

test('休眠与锁屏叠加，23:59 解除手动安静后午夜不补问候，按解锁时刻重算提醒', t => {
  const { events, power, manual, wait } = careAt(t, 22, 40, 60)
  wait(15)
  power.emit('suspend')
  wait(60)
  power.emit('resume')
  power.emit('lock-screen')
  wait(2)
  manual(true)
  power.emit('unlock-screen')
  wait(2)
  manual(false)
  wait(42)
  assert.deepEqual(events, [])
  wait(1)
  assert.deepEqual(events, ['深夜提醒'])
  wait(15)
  assert.deepEqual(events, ['深夜提醒', '小憩提醒'])
})

test('深夜启动不立刻催睡，手动安静期间错过的提醒只消耗一次，未来时段正常问候', t => {
  const { events, manual, wait } = careAt(t, 3, 59, 0)
  wait(1)
  assert.deepEqual(events, [])
  manual(true)
  wait(45)
  manual(false)
  wait(14)
  assert.deepEqual(events, [])
  wait(1)
  wait(2)
  assert.deepEqual(events, ['晨间问候'])
})
