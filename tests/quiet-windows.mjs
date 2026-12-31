// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const bundle = buildSync({
  stdin: { resolveDir: fileURLToPath(new URL('../src/main/', import.meta.url)),
    contents: "export * from './quiet-windows';export * from './pet-pointer'" },
  bundle: true, write: false, platform: 'node', format: 'esm',
}).outputFiles[0].contents
const { QuietWindows, PetPointer } = await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'))

const left = { x: -1920, y: -120, width: 1920, height: 1080 }
const right = { x: 0, y: 0, width: 2560, height: 1440 }

function fixture(enabled = true, petArea) {
  const calls = [], updates = [], pauses = [], media = []
  function window(name, x, visible) {
    return {
      x, visible, isDestroyed: () => false, isVisible() { return this.visible },
      getBounds() { return { x: this.x - 200, y: 0, width: 400, height: 400 } },
      hide() { this.visible = false; calls.push('-' + name) },
      showInactive() { this.visible = true; calls.push('+' + name) },
    }
  }
  const pet = window('pet', -900, false)
  const windows = { settings: window('settings', -300, true), chat: window('chat', 700, true) }
  const open = { settings: true, chat: true, status: false }
  const foreground = { quietEnabled: enabled }
  const system = { manual: false, suspended: false, locked: false }
  const quiet = new QuietWindows({
    system: () => system, foreground, pet: () => pet, petArea,
    panels: () => ({ getVisibility: () => open, getWindow: key => windows[key] }),
    physicalPoint: ({ x, y }) => x < 0 ? { x: x * 2, y: y * 2 } : { x, y },
    setAwayPaused: paused => {
      pauses.push(paused)
      if (paused) quiet.setAway({ away: false })
    },
    setCompanionshipPaused: paused => media.push(paused),
    publish: value => updates.push(value),
  })
  const sample = (monitor = null, appMode = null) => {
    foreground.snapshot = { monitor, appMode }
    quiet.refresh()
  }
  quiet.start()
  return { calls, updates, windows, open, foreground, system, pet, quiet, sample, pauses, media }
}

test('前台陪伴与媒体仅在露娜可见且朝日在场时检测，离开、隐藏、免打扰与退出都暂停', () => {
  const { media, sample, quiet, pet, system } = fixture()
  assert.equal(media.at(-1), true)
  sample()
  assert.equal(media.at(-1), false)
  quiet.setAway({ away: true })
  assert.equal(media.at(-1), true)
  sample(right)
  assert.equal(media.at(-1), true)
  quiet.setAway({ away: false })
  assert.equal(media.at(-1), false)
  quiet.setPetVisible(false)
  assert.equal(media.at(-1), true)
  quiet.setPetVisible(true)
  assert.equal(media.at(-1), false)
  pet.visible = false
  quiet.syncCompanionship()
  assert.equal(media.at(-1), true)
  pet.visible = true
  quiet.syncCompanionship()
  for (const reason of ['manual', 'locked', 'suspended']) {
    system[reason] = true
    quiet.refresh()
    assert.equal(media.at(-1), true)
    system[reason] = false
    quiet.refresh()
    assert.equal(media.at(-1), false)
  }
  sample(null, 'quiet')
  assert.equal(media.at(-1), true)
  sample(left)
  assert.equal(media.at(-1), true)
  sample(right)
  assert.equal(media.at(-1), false)
  quiet.stop()
  assert.equal(media.at(-1), true)
})

test('上下两屏只根据露娜本体判断全屏退让，头顶透明区域不改变所在显示器', () => {
  const { pet, sample, quiet } = fixture(true, rect => ({ ...rect, y: rect.y + 220, height: 810 }))
  pet.getBounds = () => ({ x: 0, y: -580, width: 1180, height: 1030 })
  sample({ x: 0, y: -1080, width: 1920, height: 1080 })
  assert.equal(pet.visible, true)
  sample({ x: 0, y: 0, width: 1920, height: 1080 })
  assert.equal(pet.visible, false)
  quiet.stop()
})

test('离开不隐藏窗口，恢复只发一次信号，重读快照没有问候或时长', () => {
  const { calls, quiet, updates, sample, pauses } = fixture()
  assert.equal(pauses.at(-1), true)
  sample()
  assert.equal(pauses.at(-1), false)
  quiet.setAway({ away: true })
  quiet.setAway({ away: true })
  quiet.refresh()
  sample(right)
  assert.ok(quiet.snapshot.away)
  assert.equal(pauses.at(-1), false)
  quiet.setAway({ away: false, returned: 'long' })
  quiet.setAway({ away: false, returned: 'long' })
  assert.deepEqual(updates, [
    { revision: 1, manual: false, locked: false, suspended: false, foreground: undefined, away: true },
    { revision: 2, manual: false, locked: false, suspended: false, foreground: undefined, returned: 'long' },
  ])
  assert.ok(!('returned' in quiet.snapshot))
  assert.deepEqual(calls, ['+pet', '-chat'])
})

test('离开中转入更高优先级时，只变更一次，不唤回、不补发', () => {
  for (const cause of ['manual', 'locked', 'suspended', 'quiet', 'hide', 'screen', 'tray']) {
    const { quiet, system, sample, updates, pauses } = fixture()
    sample()
    quiet.setAway({ away: true })
    if (cause === 'tray') quiet.setPetVisible(false)
    else if (cause === 'screen') sample(left)
    else if (cause in system) { system[cause] = true; quiet.refresh() }
    else sample(null, cause)
    assert.equal(pauses.at(-1), true, cause)
    assert.equal(updates.length, 2, cause)
    assert.ok(!quiet.snapshot.away)
    quiet.setAway({ away: false, returned: 'long' })
    if (cause in system) system[cause] = false
    if (cause === 'tray') quiet.setPetVisible(true)
    sample()
    assert.equal(pauses.at(-1), false)
    assert.ok(!updates.some(value => value.returned))
  }
})

test('全屏启动无闪现，分屏只让开各自窗口，重复采样不产生事件，恢复不抢焦点', () => {
  const { calls, updates, quiet, sample, open } = fixture()
  assert.deepEqual(calls, [])
  sample(left)
  assert.deepEqual(calls, ['-settings'])
  assert.equal(open.settings, true)
  assert.deepEqual(quiet.snapshot, { revision: 1, locked: false, manual: false, suspended: false, foreground: 'hide' })
  sample({ ...left })
  sample(right)
  assert.deepEqual(calls, ['-settings', '+pet', '-chat', '+settings'])
  sample()
  sample()
  assert.deepEqual(calls.slice(4), ['+chat'])
  assert.equal(updates.length, 2)
  assert.equal(updates[1].foreground, undefined)
})

test('首个样本返回前就遵守手动安静，关闭识别不再等旧样本', () => {
  const { calls, quiet, foreground, system } = fixture()
  system.manual = true
  quiet.refresh()
  assert.equal(quiet.snapshot.manual, true)
  assert.deepEqual(calls, [])
  foreground.quietEnabled = false
  quiet.refresh()
  assert.deepEqual(calls, ['+pet'])
  assert.equal(quiet.snapshot.revision, 1)
})

test('跨屏按物理边界重算，名单安静让位于同屏全屏，名单退场覆盖所有屏幕', () => {
  const { pet, windows, calls, quiet, sample, system } = fixture()
  sample(left, 'quiet')
  assert.equal(quiet.snapshot.foreground, 'hide')
  pet.x = -961
  quiet.refresh()
  assert.equal(quiet.snapshot.foreground, 'quiet')
  assert.equal(pet.visible, true)
  pet.x = -960
  quiet.refresh()
  assert.equal(pet.visible, false)
  pet.x = 0
  quiet.refresh()
  assert.equal(pet.visible, true)
  sample(left, 'hide')
  assert.equal(windows.chat.visible || windows.settings.visible || pet.visible, false)
  system.manual = true
  sample()
  assert.equal(quiet.snapshot.manual, true)
  assert.equal(quiet.snapshot.foreground, undefined)
  assert.deepEqual(calls.slice(-3), ['+pet', '+chat', '+settings'])
})

test('退场前后手动隐藏、退场期间关闭面板，结束后都不唤回', () => {
  const { quiet, pet, windows, sample, open } = fixture()
  sample()
  quiet.setPetVisible(false)
  sample(left)
  open.settings = false
  sample()
  assert.equal(windows.settings.visible || pet.visible || quiet.wantsPet, false)
  quiet.setPetVisible(true)
  assert.ok(pet.visible)
  sample(null, 'hide')
  quiet.setPetVisible(false)
  sample()
  assert.equal(pet.visible, false)
  sample(left)
  quiet.setPetVisible(true)
  assert.equal(pet.visible, false)
  sample()
  assert.ok(pet.visible)
})

test('锁屏和休眠期间停止检测，解锁等新样本，原全屏未退出时保持隐藏', () => {
  const { calls, foreground, system, quiet, sample, updates } = fixture()
  sample()
  sample(left)
  const last = calls.length
  foreground.quietEnabled = false
  system.locked = true
  system.suspended = true
  sample()
  system.suspended = false
  quiet.refresh()
  assert.ok(quiet.snapshot.locked)
  system.locked = false
  foreground.quietEnabled = true
  foreground.snapshot = undefined
  quiet.refresh()
  assert.ok(quiet.snapshot.locked)
  sample(left)
  assert.equal(quiet.snapshot.foreground, 'hide')
  assert.equal(calls.length, last)
  foreground.quietEnabled = false
  foreground.snapshot = undefined
  quiet.refresh()
  assert.deepEqual(calls.slice(last), ['+pet', '+settings'])
  assert.deepEqual(updates.map(s => s.revision), [1, 2, 3, 4, 5])
})

test('禁用时直接显示，意外隐藏不擅自恢复，退出后不处理迟到样本', () => {
  const { calls, foreground, quiet, pet, sample } = fixture(false)
  assert.deepEqual(calls, ['+pet'])
  pet.visible = false
  foreground.quietEnabled = true
  sample(left)
  sample()
  assert.equal(pet.visible, false)
  quiet.stop()
  const count = calls.length
  sample(null, 'hide')
  assert.equal(calls.length, count)
})

test('隐藏一小时不提前打断全屏，主动唤回、重新隐藏及退出会撤销定时器', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { sample, quiet, pet } = fixture()
  const tray = []
  const refresh = () => tray.push(quiet.hiddenForHour)
  sample()
  quiet.hideForHour(refresh)
  t.mock.timers.tick(3_599_999)
  assert.equal(pet.visible, false)
  assert.equal(quiet.wantsPet, false)
  sample(left)
  t.mock.timers.tick(1)
  assert.equal(quiet.wantsPet, true)
  assert.equal(pet.visible, false)
  assert.deepEqual(tray, [true, false])
  sample()
  assert.equal(pet.visible, true)
  quiet.hideForHour(refresh)
  quiet.setPetVisible(true)
  assert.equal(quiet.hiddenForHour, false)
  quiet.setPetVisible(false)
  t.mock.timers.tick(3_600_000)
  assert.equal(quiet.wantsPet, false)
  quiet.hideForHour(refresh)
  quiet.stop()
  t.mock.timers.tick(3_600_000)
  assert.equal(quiet.wantsPet, false)
  assert.equal(tray.length, 4)
})

test('游戏拦住转发时，按本窗坐标补报悬停，命中才置前，不抢焦点，退出及时停采', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const points = [], hits = []
  let reads = 0, raises = 0, permitted = true, top = true, cursor = { x: 50, y: 50 }
  const win = { isDestroyed: () => false, isVisible: () => true, getBounds: () => left,
    moveTop() { raises++ }, setIgnoreMouseEvents(ignore) { hits.push(ignore) } }
  const pointer = new PetPointer(win, () => { reads++; return cursor }, p => points.push(p), () => permitted, () => top)
  pointer.sync()
  assert.equal(points.length, 0)
  cursor = {x:-900, y:100}
  t.mock.timers.tick(60)
  assert.deepEqual(points, [{x:1020,y:220}])
  t.mock.timers.tick(20)
  assert.equal(points.length, 1)
  pointer.input(false)
  assert.equal(raises, 1)
  const start = reads
  t.mock.timers.tick(500)
  assert.equal(reads, start)
  top = false
  pointer.input(true)
  cursor = {x:45,y:10}
  t.mock.timers.tick(20)
  assert.equal(points.at(-1), null)
  pointer.input(false)
  assert.deepEqual(hits, [false,true,false])
  assert.equal(raises,1)
  permitted = false
  pointer.input(true)
  const locked = reads
  t.mock.timers.tick(200)
  assert.equal(reads,locked)
  permitted = true
  pointer.sync()
  pointer.stop()
  t.mock.timers.tick(200)
  assert.equal(reads,locked + 1)
})
