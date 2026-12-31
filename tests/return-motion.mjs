// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

// A synthetic portrait records the pose passed to both drawing backends.
const source = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/motion/player.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
}).outputFiles[0].contents
const { startPlayer } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

function scene(t) {
  const prior = {}
  for (const [name, value] of Object.entries({
    window: new EventTarget(), location: { search: '' },
    document: Object.assign(new EventTarget(), { createElement: () => ({ getContext: () => ({}) }) }),
  })) {
    prior[name] = globalThis[name]
    globalThis[name] = value
  }
  const s = { ui: {}, bg: {}, lines: [] }
  const canvas = Object.assign(new EventTarget(), { dataset: {}, style: {} })
  const portrait = {
    draw(p) { s.p = p }, height: 1448, drop: 0, dispose() {},
    prepareRaise() {}, prepareClose() { return true }, closeReady: true,
  }
  const stop = startPlayer(canvas, portrait, {
    host: {
      hit() {}, daily: () => s.ui, background: () => s.bg,
      onReturn(f) { s.receive = f; return () => { delete s.receive } },
      onQuietChange(f) { s.change = f }, onAction(f) { s.action = f },
      onTask(f) { s.task = f }, onWorkCue(f) { s.cue = f },
    },
    selfTest: true, preview(step) { s.step = step }, reactions: {},
    line(text) { s.lines.push(text) },
  })
  t.after(() => {
    stop()
    for (const [k, v] of Object.entries(prior)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
    assert.equal(s.receive, undefined)
  })
  return s
}

for (const kind of ['short', 'long']) test(kind + ' · 抬眸、颔首、余笑后回到原姿，保留呼吸，无台词与重复迎接', t => {
  const s = scene(t)
  s.bg.doNotDisturb = true
  s.change()
  s.step(300)
  s.bg.doNotDisturb = false
  s.change()
  assert.equal(s.receive(kind), true)
  assert.equal(s.receive(kind), false)
  if (kind === 'long') s.ui = { bubble: true, returnBubble: true }
  s.step(.2)
  const first = s.p
  assert.equal(first.state, '抬眸相迎')
  assert.ok(first.gazeY < -.2 && first.nod < 0 && first.smile < .1)
  s.step(.52)
  assert.ok(s.p.nod > .18 && s.p.smile > .5 && s.p.mouth === 0)
  assert.equal(s.p.eyeAccent, 'laugh')
  assert.equal(s.p.lidArt, 'gentle')
  assert.equal(s.p.blink, 1)
  assert.notEqual(s.p.breath, first.breath)
  s.step(.45)
  assert.ok(s.p.nod < -.2 && s.p.smile > .5)
  assert.equal(s.p.eyeAccent, undefined)
  assert.equal(s.p.lidArt, undefined)
  assert.equal(s.p.blink, 0)
  s.step(.5)
  assert.equal(s.p.state, kind === 'long' ? '抬眸相迎' : '静静相伴')
  s.step(.35)
  s.ui = {}
  assert.equal(s.p.state, '静静相伴')
  assert.equal(s.p.smile, 0)
  assert.equal(s.receive(kind), false)
  assert.deepEqual(s.lines, [])
})

test('更高优先级请求不排队，其他气泡、关闭开关或新面板立即打断', t => {
  const s = scene(t)
  for (const field of ['bubble', 'blocked', 'waiting', 'returnDisabled']) {
    s.ui = { [field]: true }
    assert.equal(s.receive('short'), false)
    s.ui = {}
    s.step(.12)
    assert.notEqual(s.p.state, '抬眸相迎')
    assert.equal(s.receive('long'), true)
    s.step(.2)
    s.ui = { [field]: true }
    s.step(.04)
    assert.notEqual(s.p.state, '抬眸相迎')
    s.ui = {}
    s.step(.1)
    assert.notEqual(s.p.state, '抬眸相迎')
    s.step(11)
  }
  for (const flag of ['locked', 'doNotDisturb', 'timer', 'desktop']) {
    s.bg = { [flag]: true }
    assert.equal(s.receive('short'), false)
    s.bg = {}
    s.change()
    assert.notEqual(s.p.state, '抬眸相迎')
  }
})

test('新任务与收本优先，稳定读页可持本迎接新的返回', t => {
  const s = scene(t)
  assert.equal(s.receive('long'), true)
  s.task('A', 'work')
  s.step(1.4)
  assert.equal(s.p.state, '垂眸读页')
  assert.equal(s.receive('short'), false)
  s.step(12)
  assert.equal(s.receive('short'), true)
  s.step(.25)
  assert.equal(s.p.state, '抬眸相迎')
  assert.ok(s.p.holding)
  s.task('A', 'done')
  assert.equal(s.receive('long'), false)
  s.step(4)
  assert.notEqual(s.p.state, '抬眸相迎')
})

test('主动小憩与尚未消退的轻嗔不被覆盖，长时间断帧不补笑', t => {
  const s = scene(t)
  s.bg.doNotDisturb = true
  s.change()
  s.action('sleepy')
  s.bg.doNotDisturb = false
  s.change()
  assert.equal(s.receive('long'), false)
  s.step(.5)
  assert.equal(s.p.state, '微困')
  s.bg.doNotDisturb = true
  s.change()
  for (let i = 0; i < 3; i++) s.action('poke')
  s.step(1.6)
  s.bg.doNotDisturb = false
  s.change()
  assert.equal(s.receive('short'), false)
  s.step(11)
  assert.equal(s.receive('short'), true)
  s.step(3)
  assert.notEqual(s.p.state, '抬眸相迎')
})

test('触摸、手选动作、免打扰和隐藏打断迎接，离开再回来也不补演', t => {
  const s = scene(t)
  assert.equal(s.receive('short'), true)
  s.step(.25)
  s.action('pat')
  s.step(.1)
  assert.equal(s.p.state, '轻抚发冠')
  s.step(11)
  s.action('reaction:listen')
  assert.equal(s.receive('long'), false)
  s.bg.locked = true
  s.change()
  s.bg.locked = false
  s.change()
  assert.equal(s.receive('long'), true)
  s.step(.14)
  s.bg.doNotDisturb = true
  s.change()
  assert.notEqual(s.p.state, '抬眸相迎')
  s.bg.doNotDisturb = false
  s.change()
  assert.notEqual(s.p.state, '抬眸相迎')
  s.step(11)
  assert.equal(s.receive('short'), true)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  s.step(.2)
  assert.notEqual(s.p.state, '抬眸相迎')
})
