// SPDX-License-Identifier: MPL-2.0
// Test the migrated, mixed file and independent retention without a desktop.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const bundle = buildSync({
  stdin: { resolveDir: fileURLToPath(new URL('../src/', import.meta.url)), contents: [
    "export * from './shared/remark-storage'", "export * from './main/remark-log'",
  ].join('\n') },
  bundle: true, platform: 'node', format: 'esm', write: false,
})
const { normalizeStorage, RemarkLog } = await import('data:text/javascript;base64,' +
  Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const day = 86_400_000

function fixture(t, old = [], prefs = {}) {
  let now = day * 5
  let file = old
  const settings = { remarks: { ...normalizeStorage(), ...prefs } }
  const store = { readRemarks: () => structuredClone(file), saveRemarks: entries => { file = entries },
    getSettings: () => settings }
  const log = new RemarkLog(store, () => {}, () => now)
  t.after(() => log.dispose())
  return { log, set: values => Object.assign(settings.remarks, values), file: () => file,
    advance: delta => { now += delta }, entries: () => log.list().entries.map(e => e.text) }
}

test('首次安装只保存 AI 吐槽，升级沿用旧版保存偏好且不扩大内容权限', () => {
  assert.equal(normalizeStorage().save, false)
  assert.equal(normalizeStorage().saveAI, true)
  const old = normalizeStorage({ save: false, limit: 6, days: 13, saveMedia: true })
  assert.deepEqual(old, { save: false, limit: 6, days: 13, saveMedia: true,
    saveAI: false, limitAI: 6, daysAI: 13, saveMediaAI: false, saveWorkAI: false })
  assert.equal(normalizeStorage({ save: true }).saveAI, true)
  assert.deepEqual(normalizeStorage(old), old)
  const broken = normalizeStorage({ limitAI: 1001, daysAI: NaN, saveAI: 1, saveWorkAI: 'yes' })
  assert.equal(broken.limitAI, 100)
  assert.equal(broken.daysAI, 7)
  assert.equal(broken.saveAI, false)
  assert.equal(broken.saveWorkAI, false)
})

test('老记录按来源分开显示，按栏清空，不接受空参数或未知栏', t => {
  const old = [
    { kind: 'idle', text: 'AI 旧记录', time: day * 4, online: true },
    { kind: 'idle', text: '本地旧记录', time: day * 3 },
  ]
  const { log, entries, file } = fixture(t, old)
  assert.deepEqual(log.list().entries.map(e => e.online), [true, false])
  assert.throws(() => log.clear('all'))
  assert.throws(() => log.clear())
  assert.deepEqual(file(), old)
  log.clear('local')
  assert.deepEqual(entries(), ['AI 旧记录'])
  log.clear('ai')
  assert.deepEqual(file(), [])
})

test('AI 与本地条数、天数和停存互不影响，短期限先到即清', t => {
  const { log, set, entries, advance } = fixture(t, [], { save: true, limit: 1, limitAI: 2, days: 1, daysAI: 3 })
  const add = (text, online) => log.add({ text, kind: 'idle', online })
  add('一', true)
  add('二', true)
  add('三', true)
  add('甲')
  advance(day / 2)
  add('乙')
  assert.deepEqual(entries(), ['乙', '三', '二'])
  set({ saveAI: false })
  add('四', true)
  advance(day)
  assert.deepEqual(entries(), ['三', '二'])
  add('丙')
  assert.deepEqual(entries(), ['丙', '三', '二'])
  advance(day * 1.5)
  assert.deepEqual(entries(), [])
})

test('独立保护含标题、歌手及工作信息的记录，保存时只留标签和台词', t => {
  const { log, entries, set, file } = fixture(t, [], { save: true })
  const media = { text: '歌手甲的歌', kind: 'entertainment', scene: 'music', online: true, sensitive: true }
  const work = { text: '论文写得怎么样？', kind: 'work', scene: 'work', online: true, prompt: '不可保存' }
  const local = { text: '正在听《合成曲》', kind: 'entertainment' }
  log.add(media)
  log.add(work)
  log.add(local)
  assert.deepEqual(entries(), [])
  set({ saveMediaAI: true })
  log.add(media)
  log.add(local)
  log.add(work)
  assert.deepEqual(entries(), ['歌手甲的歌'])
  set({ saveWorkAI: true, saveMedia: true })
  log.add(work)
  log.add(local)
  assert.deepEqual(entries(), [local.text, work.text, media.text])
  assert.deepEqual(file().map(item => item.scene), [undefined, 'work', 'music'])
  assert.doesNotMatch(JSON.stringify(file()), /prompt|不可保存|sensitive/)
  log.clear('ai')
  assert.deepEqual(entries(), [local.text])
})

test('文件损坏时清空单栏不会误删另一栏', t => {
  const { log, file } = fixture(t, '读取异常')
  assert.throws(() => log.clear('ai'))
  log.add({ text: '有时间吗？', kind: 'idle', online: true })
  assert.equal(file(), '读取异常')
})
