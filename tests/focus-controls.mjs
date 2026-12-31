// SPDX-License-Identifier: MPL-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/main/focus-controls.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'node',
}).outputFiles[0].contents
const { focusMenu, focusForPet, registerFocusControls } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'))

test('托盘与右键共用阶段操作，旧菜单保留原版本，仅查看时打开状态卡', () => {
  const calls = []
  const timer = { snapshot: { enabled: false }, command: (...args) => calls.push(args) }
  const menu = () => focusMenu(timer, () => calls.push('open'))
  assert.deepEqual(menu(), [])
  for (const [phase, paused, actions] of [
    ['idle', false, ['start']], ['focus', false, ['pause', 'stop']], ['focus', true, ['resume', 'stop']],
    ['ready', false, ['rest', 'stop']], ['rest', false, ['pause', 'stop']], ['rest', true, ['resume', 'stop']],
    ['finished', false, ['start']],
  ]) {
    timer.snapshot = { enabled: true, phase, paused, revision: 7 }
    const [{ submenu }] = menu()
    timer.snapshot.revision++
    for (const item of submenu) item.click?.()
    assert.deepEqual(calls.splice(0), [...actions.map(action => [action, 7]), 'open'])
  }
})

test('安静、退场、隐藏及面板操作只发状态，恢复没有待播放队列', () => {
  const snapshot = { revision: 9, phase: 'ready', enabled: true }
  const update = { snapshot, issuedAt: 100, cue: 'focusEnd' }
  for (const quiet of [{ manual: true }, { locked: true }, { suspended: true }, { away: true },
    { foreground: 'hide' }, { foreground: 'quiet' }]) {
    assert.deepEqual(focusForPet(update, quiet, true, false), { snapshot, issuedAt: 100 })
  }
  assert.equal(focusForPet(update, {}, false, false).cue, undefined)
  assert.equal(focusForPet(update, {}, true, true).cue, undefined)
  assert.equal(focusForPet(update, {}, true, false).cue, 'focusEnd')
})

test('读取和操作均校验窗口，拒绝未知命令及无效版本', () => {
  const ipc = {}, calls = [], snapshot = { revision: 4 }
  registerFocusControls({ handle(name, fn) { ipc[name] = fn } }, {
    snapshot, command(...args) { calls.push(args); return snapshot },
  }, event => event.allowed)
  const read = ipc['luna:get-focus-timer'], control = ipc['luna:control-focus']
  const ok = { allowed: true }
  assert.throws(() => read({}))
  assert.throws(() => control({}, 'stop', 4))
  for (const bad of [-1, undefined, '4', 2.5, Infinity]) assert.throws(() => control(ok, 'start', bad))
  assert.throws(() => control(ok, 'next', 4))
  assert.equal(read(ok), snapshot)
  assert.equal(control(ok, 'pause', 4), snapshot)
  assert.deepEqual(calls, [['pause', 4]])
})
