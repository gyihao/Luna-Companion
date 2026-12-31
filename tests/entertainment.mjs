// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/motion/entertainment.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false,
})
const { Entertainment } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

const music = { music: true }
const video = { video: true }
const all = { game: true, video: true, music: true }

function setup(input, expressionSeconds = 6, actionSeconds = 12) {
  const clock = new Entertainment()
  const rates = { enabled: true, expressionSeconds, actionSeconds, lineSeconds: 12 }
  const settings = {
    music: { ...rates }, video: { ...rates }, game: { ...rates },
    headphones: 'auto', noteSeconds: 4, hourlyLines: 3,
  }
  let now = 0
  clock.step(now, settings, input)
  function step(flags = input, dt = 1) {
    now += dt
    return clock.step(now, settings, flags)
  }
  function wait(seconds, flags = input) {
    for (let i = 0; i < seconds; i++) assert.equal(step(flags).cue, undefined, 'unexpected cue at ' + now)
  }
  return { clock, settings, step, wait, shown: cue => clock.shown(cue, now) }
}

test('游戏高于视频，听歌独立叠加。动作期间按最新场景让位与恢复', () => {
  const s = setup(all)
  const first = s.step()
  assert.equal(first.watch, 'game')
  assert.ok(first.music && first.headphones && !first.cue)
  const holding = s.step({ ...all, busy: true })
  assert.equal(holding.scene, 'game')
  assert.equal(holding.watch, undefined)
  assert.ok(holding.headphones)
  assert.equal(s.step({ ...video, busy: true }).watch, undefined)
  assert.equal(s.step(video).watch, 'video')
  assert.equal(s.step({ ...video, busy: true }).watch, undefined)
  assert.equal(s.step(music).watch, undefined)
  assert.equal(s.step({}).scene, undefined)
})

test('手选无需自动检测，关闭立即撤下。不明媒体和常戴耳机不会凭空带出演出或音符', () => {
  const s = setup({})
  for (const name of ['music', 'video', 'game']) s.settings[name].enabled = false
  s.settings.headphones = 'always'
  for (let i = 0; i < 20; i++) {
    const frame = s.step(all)
    assert.equal(frame.scene, undefined)
    assert.ok(frame.headphones && !frame.note && !frame.cue)
  }
  const manual = { manual: 'video' }
  assert.equal(s.step(manual).watch, 'video')
  s.wait(5, manual)
  const { cue } = s.step(manual)
  assert.equal(cue.scene, 'video')
  assert.equal(s.step().watch, undefined)
  assert.ok(!s.clock.current(cue) && !s.shown(cue))
  assert.ok(s.step({ manual: 'music' }).music)
  assert.ok(!s.step({ manual: 'music', blocked: true }).music)
})

test('手选听歌纠正自动视频，游戏仍优先。手选观影允许后台音乐', () => {
  const s = setup(video)
  const manual = { manual: 'music', video: true }
  const listening = s.step(manual)
  assert.equal(listening.scene, 'music')
  assert.equal(listening.watch, undefined)
  assert.ok(listening.headphones)
  const game = s.step({ ...manual, game: true })
  assert.equal(game.watch, 'game')
  assert.ok(game.music)
  assert.equal(s.step(video).watch, 'video')
  const watching = s.step({ manual: 'video', music: true })
  assert.equal(watching.watch, 'video')
  assert.ok(watching.music && watching.headphones)
})

test('耳机随播放、常戴及关闭与音符调频互不干扰，短停、切歌不重复开场', () => {
  const s = setup(music, 0, 0)
  for (let i = 0; i < 3; i++) assert.ok(!s.step().note)
  assert.ok(s.step().note)
  assert.ok(!s.step({}).headphones)
  s.settings.headphones = 'off'
  s.settings.noteSeconds = 2
  for (let i = 0; i < 2; i++) {
    const frame = s.step()
    assert.ok(frame.music && !frame.note && !frame.headphones && !frame.cue)
  }
  assert.ok(s.step().note)
  s.settings.noteSeconds = 0
  s.settings.headphones = 'auto'
  for (let i = 0; i < 20; i++) {
    const frame = s.step()
    assert.ok(frame.headphones && !frame.note && !frame.cue)
  }
})

test('短暂重叠只演主场景，次场景独立计时，错过的动作不补', () => {
  const s = setup(all)
  s.settings.video.expressionSeconds = 9
  s.settings.music.actionSeconds = 0
  s.wait(5)
  assert.deepEqual(s.step().cue, { scene: 'game', kind: 'expression' })
  s.wait(3, { ...music, ...video })
  assert.deepEqual(s.step({ ...video, ...music }).cue, { scene: 'video', kind: 'expression' })
  s.wait(7, music)
  assert.deepEqual(s.step(music).cue, { scene: 'music', kind: 'expression' })
})

test('同一帧只给一次机会，神态和动作同频时轮流，切场景仍留足间隔', () => {
  const s = setup(video, 6, 6)
  s.wait(5)
  assert.equal(s.step().cue.kind, 'action')
  s.wait(5)
  assert.equal(s.step().cue.kind, 'expression')
  const t = setup({ ...music, ...video }, 6, 0)
  t.settings.music.expressionSeconds = 7
  t.wait(5)
  assert.equal(t.step().cue.scene, 'video')
  t.wait(8, music) // Music falls due on second 8, too close to video on second 6.
  assert.equal(t.step(music).cue.scene, 'music')
})

test('忙碌、免打扰、时间断档和临时改频都不会积压机会', () => {
  const s = setup(video)
  s.wait(5)
  s.wait(1, { ...video, busy: true })
  s.wait(5)
  assert.equal(s.step().cue.kind, 'action')
  const hidden = s.step({ ...video, blocked: true })
  assert.equal(hidden.scene, undefined)
  s.wait(6)
  assert.equal(s.step(video, 300).cue, undefined)
  s.wait(5)
  assert.equal(s.step().cue.kind, 'expression')
  s.settings.video.expressionSeconds = 0
  s.settings.video.actionSeconds = 20
  s.wait(20)
  assert.equal(s.step().cue.kind, 'action')
})

test('自身气泡不打断演出，完整动作腾手、神态保留观赏，外部互动即停', () => {
  const s = setup(video)
  s.wait(5)
  const expression = s.step().cue
  const face = { ...video, performing: expression }
  assert.ok(s.shown(expression))
  assert.equal(s.step(face).watch, 'video')
  assert.ok(s.clock.current(expression))
  s.wait(4)
  const action = s.step().cue
  const hands = { ...video, performing: action }
  assert.ok(!s.clock.current(expression))
  assert.equal(s.step(hands, .58).watch, undefined)
  assert.ok(!s.shown(action)) // the previous line is still cooling down
  assert.ok(s.clock.current(action))
  s.wait(6, hands)
  assert.ok(s.clock.current(action))
  assert.equal(s.step({ ...hands, busy: true }).watch, undefined)
  assert.ok(!s.clock.current(action))
  assert.equal(s.step().watch, 'video')
})

test('借手过程中撤销或迟迟未出画的演出不能再占用观赏姿势', () => {
  for (const reason of ['disabled', 'late', 'off']) {
    const s = setup(video, 0, 6)
    s.wait(5)
    const cue = s.step().cue
    const hands = { ...video, performing: cue }
    assert.equal(s.step(hands).watch, undefined)
    if (reason === 'disabled') s.settings.video.enabled = false
    if (reason === 'off') s.settings.video.actionSeconds = 0
    if (reason === 'late') s.step(hands)
    assert.equal(s.step(hands).watch, reason === 'disabled' ? undefined : 'video')
    assert.ok(!s.clock.current(cue))
    assert.ok(!s.shown(cue))
  }
})

test('只在演出首帧说话。错过、伪造和过期机会不扣额度，单场景间隔按实际发言算', () => {
  const s = setup(music)
  s.wait(5)
  const missed = s.step().cue
  assert.ok(!s.shown({ ...missed }))
  assert.ok(!s.clock.shown(missed, 8.1))
  assert.ok(!s.clock.current(missed))
  s.wait(5)
  const cue = s.step().cue
  s.step({ ...music, performing: cue }, .58)
  assert.ok(s.shown(cue))
  assert.ok(!s.shown(cue))
  s.wait(5)
  assert.ok(!s.shown(s.step().cue))
  s.wait(5)
  assert.ok(s.shown(s.step(music, 1.02).cue))
})

test('三场景共用滚动一小时发言上限，关闭、切场和静音不能绕过', () => {
  const s = setup(music)
  s.settings.hourlyLines = 2
  s.wait(5)
  assert.ok(s.shown(s.step().cue))
  s.wait(6, video)
  assert.ok(s.shown(s.step(video).cue))
  s.wait(6, all)
  assert.ok(!s.shown(s.step(all).cue))
  s.wait(3579, {})
  s.wait(6, all)
  assert.ok(s.shown(s.step(all).cue))
  s.wait(5, music)
  assert.ok(!s.shown(s.step({ ...music, muted: true }).cue))
  s.settings.music.lineSeconds = 0
  s.wait(5)
  assert.ok(!s.shown(s.step().cue))
  s.settings.music.lineSeconds = 12
  s.wait(5)
  assert.ok(s.shown(s.step().cue))
})
