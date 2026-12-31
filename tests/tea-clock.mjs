// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const bundle = buildSync({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/motion/', import.meta.url)),
    contents: 'export {TeaClock} from "./tea-clock"; export {BehaviorScheduler} from "./behavior-scheduler"',
  },
  bundle: true, platform: 'node', format: 'esm', write: false,
})
const { TeaClock, BehaviorScheduler } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

const rest = { resting: true }
const earliest = 22 * 60

function scene(random = () => 0, seconds = earliest) {
  const scheduler = new BehaviorScheduler()
  const clock = new TeaClock(scheduler, random)
  let now = 0
  function frame(dt = 1, { enabled = true, busy = false, resting = false, paused = false, phase = 'calm',
      lastTouchAge = 10, ownerBusy = false, sharingPage = false, claimed = false } = {}) {
    now += dt
    const mood = { phase, lastTouchAge }
    scheduler.step({ now, working: ownerBusy, sharingPage, asahiCount: 0, mood })
    if (claimed) assert.ok(scheduler.claim('idle', 'other', 1))
    return clock.step(now, { enabled, interval: seconds, busy, resting, paused, mood })
  }
  function wait(seconds, flags) {
    for (let i = 0; i < seconds; i++) assert.equal(frame(1, flags), false, 'unexpected tea at ' + now)
  }
  return {
    frame, wait, clock,
    manual: () => clock.manual(now),
    cooldown: (key, seconds) => scheduler.cooldowns.start(key, now, seconds),
    ready: () => scheduler.cooldowns.ready('tea-rest', now),
  }
}

test('空闲按秒喝茶，默认 240 秒，短间隔不受番茄休息冷却限制，打断不会重播', () => {
  for (const configured of [5, 47, null]) {
    const s = scene(() => 0, configured)
    const interval = configured ?? 240
    s.frame(0)
    s.wait(interval - 1)
    assert.ok(s.frame())
    assert.ok(!s.ready())
    s.clock.interrupt()
    s.wait(interval)
    assert.ok(s.frame(1, { phase: 'warm' }))
  }
})

test('忙碌、刚被摸、闹别扭和跳帧均不累计，恢复后还须连续安静四秒', () => {
  const s = scene()
  s.frame(0)
  s.wait(earliest - 6)
  s.wait(100, { busy: true })
  s.wait(100, { lastTouchAge: 3.9 })
  s.wait(100, { phase: 'sulking' })
  assert.equal(s.frame(3600), false)
  s.wait(6)
  assert.equal(s.frame(5), false)
  s.wait(4)
  assert.ok(s.frame())
})

test('关闭自动、重置、手动喝茶都会清掉普通进度', () => {
  for (const cancel of [s => s.wait(10, { enabled: false }), s => s.clock.reset(), s => s.manual()]) {
    const s = scene()
    s.frame(0)
    s.wait(earliest - 1)
    cancel(s)
    s.wait(earliest)
    assert.ok(s.frame())
  }
})

test('休息额外机会为 35%，在第 20～45 秒尝试一次，长休息也不重复', () => {
  for (const delay of [0, 1]) {
    const rolls = [.349, delay]
    const s = scene(() => rolls.shift() ?? 0)
    s.frame(0, rest)
    s.wait(19 + delay * 25, rest)
    assert.ok(s.frame(1, rest))
    s.wait(2500, rest)
  }
  const s = scene(() => .35)
  s.frame(0, rest)
  s.wait(2500, rest)
})

test('休息开始时暂忙可稍后喝，机会到来时不合适就略过', () => {
  const s = scene()
  s.frame(0, { ...rest, busy: true })
  s.wait(19, rest)
  assert.ok(s.frame(1, rest))
  for (const flags of [{ busy: true }, { ownerBusy: true }, { claimed: true }, { lastTouchAge: 0 }, { phase: 'miffed' }]) {
    const other = scene()
    other.frame(0, rest)
    other.wait(19, rest)
    assert.equal(other.frame(1, { ...rest, ...flags }), false)
    other.wait(100, rest)
  }
})

test('喝茶避让日常、迎接、场景和舒肩的冷却，不补发错过的休息动作', () => {
  for (const key of ['daily', 'return', 'desktop', 'stretch']) {
    const s = scene()
    s.frame(0, rest)
    s.wait(19, rest)
    s.cooldown(key, 3)
    s.wait(100, rest)
  }
})

test('休息中的暂停、断帧、强制中断、手选和关闭即取消本次机会', () => {
  for (const cancel of [s => s.wait(1), s => s.frame(3, rest), s => s.clock.interrupt(),
      s => s.manual(), s => s.frame(1, { ...rest, enabled: false })]) {
    const s = scene()
    s.frame(0, rest)
    s.wait(14, rest)
    cancel(s)
    s.wait(800, rest)
  }
})

test('同一轮休息无论暂停一秒还是十几分钟，都取消原机会且不重抽', () => {
  for (const seconds of [1, 800]) {
    const s = scene()
    s.frame(0, rest)
    s.wait(9, rest)
    s.wait(seconds, { ...rest, paused: true })
    s.wait(80, rest)
  }
})

test('未抽中时来回切换也不能重抽，十分钟后的新一轮可以再试', () => {
  let first = true
  const s = scene(() => {
    if (!first) return 0
    first = false
    return .35
  })
  s.frame(0, rest)
  s.wait(80)
  s.wait(540, rest)
  s.wait(2)
  s.wait(50, rest)
  s.wait(60)
  s.wait(20, rest)
  assert.ok(s.frame(1, rest))
})

test('手选和自动后都让番茄休息的额外机会冷却十分钟', () => {
  for (const manual of [true, false]) {
    const s = scene()
    s.frame(0)
    if (manual) s.manual()
    else {
      s.wait(earliest - 1)
      assert.ok(s.frame())
    }
    s.wait(599)
    assert.ok(!s.ready())
    s.wait(1, rest)
    assert.ok(!s.ready(), '新休息已消耗一次抽取机会')
    s.wait(19, rest)
    assert.ok(s.frame(1, rest))
  }
})

test('执笔稳定后也可等到自动红茶，仍占用同一帧工作调度机会', () => {
  const s = scene()
  const page = { ownerBusy: true, sharingPage: true }
  s.frame(0, page)
  s.wait(earliest - 1, page)
  assert.ok(s.frame(1, page))
  assert.ok(!s.ready())
})
