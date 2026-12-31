// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSync } from 'esbuild'
import { fileURLToPath } from 'node:url'
const load = async modules => {
  const source = buildSync({
    stdin: { resolveDir: fileURLToPath(new URL('../src/', import.meta.url)),
      contents: modules.map(m => "export * from './" + m + "'").join('\n') },
    bundle: true, platform: 'node', format: 'esm', write: false,
  })
  return import('data:text/javascript;base64,' + Buffer.from(source.outputFiles[0].contents).toString('base64'))
}

const { ApiMeter, BudgetStop, defaultBudget, normalizeBudget, resolveLedgerMood } = await load(['main/api-meter', 'shared/api-budget'])
function setup(patch = {}) {
  let json
  const t = { now: new Date(2026, 11, 30, 21), calls: 0 }
  const store = { readApiUsage: () => json && JSON.parse(json), saveApiUsage: value => { json = JSON.stringify(value) },
    blockCorruptUsage: blockedOn => { json = JSON.stringify({ blockedOn }) } }
  const settings = { apiBudget: { ...defaultBudget, ...patch }, activeProvider: 'gemini-api' }
  const req = { systemPrompt: '私密提示', messages: [{ role: 'user', text: '隐私文字' }] }
  t.reset = () => new ApiMeter(store, () => t.now)
  t.meter = t.reset()
  t.call = (kind = 'remarks', send = async () => ({ fullText: '已收到' })) =>
    t.meter.run(settings, kind, req, () => { t.calls++; return send() })
  return Object.assign(t, { store, settings })
}

test('统计与日限额跨重启，超额暂停吐槽，可选同时停止聊天，次日自动恢复', async () => {
  const t = setup({ dailyCalls: 1 })
  await t.call()
  t.meter = t.reset()
  await assert.rejects(t.call(), BudgetStop)
  await t.call('chat')
  t.settings.apiBudget.includeChat = true
  await assert.rejects(t.call('chat'), BudgetStop)
  assert.equal(t.calls, 2)
  t.now = new Date(2026, 11, 31, 0)
  await t.call()
  assert.equal(t.meter.snapshot().remarks, 1)
  assert.equal(t.meter.snapshot().chat, 0)
  assert.doesNotMatch(JSON.stringify(t.store.readApiUsage()), /私密|隐私|已收到/)
})

test('单价按百万计，返回的用量替换预留值，估算超额在调用前阻止', async () => {
  const t = setup({ dailyCost: .004, inputPrice: 1, outputPrice: 2 })
  await t.call('remarks', async () => ({ fullText: '短句', usage: { input: 2000, output: 975 } }))
  const row = t.meter.snapshot()
  assert.equal(row.estimated, 0)
  assert.equal(row.cost, .00395)
  await assert.rejects(t.call(), BudgetStop)
  assert.equal(t.calls, 1)
  const unpriced = setup({ dailyCost: 1 })
  await assert.rejects(unpriced.call(), BudgetStop)
  const tokens = setup({ dailyTokens: 50 })
  await assert.rejects(tokens.call(), BudgetStop)
  assert.equal(tokens.calls, 0)
  assert.equal(normalizeBudget({ dailyCost: 0.0001 }).dailyCost, 0.01)
  assert.equal(normalizeBudget({ dailyCost: 1.005 }).dailyCost, 1.01)
  assert.equal(normalizeBudget({ dailyCost: -1 }).dailyCost, 0)
})

test('两个请求抢最后一次额度，仅放行一个，超时保留预留值，离线和 CLI 不计费', async () => {
  const t = setup({ dailyCalls: 1, includeChat: true })
  let reject
  const first = t.call('chat', () => new Promise((_, fail) => { reject = fail }))
  await assert.rejects(t.call(), BudgetStop)
  reject(new Error('合成超时'))
  await assert.rejects(first, /合成超时/)
  const row = t.meter.snapshot()
  assert.equal(row.estimated, 1)
  assert.equal(row.output, 512)
  for (const id of ['offline', 'agy-cli']) {
    t.settings.activeProvider = id
    await t.call('chat')
  }
  assert.deepEqual(t.meter.snapshot(), row)
})

test('损坏或只读的预算表不能让受限请求通过', async () => {
  const t = setup({ dailyCalls: 1 })
  t.store.readApiUsage = () => ({ chat: -3 })
  await assert.rejects(t.call(), BudgetStop)
  t.store.readApiUsage = () => undefined
  t.store.saveApiUsage = () => { throw Error('模拟只读') }
  await assert.rejects(t.call(), BudgetStop)
  assert.equal(t.calls, 0)
  assert.equal(t.meter.snapshot().remarks, 0)
})

test('旧账本无效暂停日期保守拦截，有效且过期的标记不抹去同存的用量', async () => {
  const t = setup({ dailyCalls: 1 })
  await t.call()
  const row = t.store.readApiUsage()
  t.store.saveApiUsage({ ...row, blockedOn: '2026-12-29' })
  t.meter = t.reset()
  assert.equal(t.meter.snapshot().remarks, 1)
  await assert.rejects(t.call(), BudgetStop)
  t.store.saveApiUsage({ ...row, blockedOn: '2026-02-31' })
  t.meter = t.reset()
  await assert.rejects(t.call('chat'), BudgetStop)
  assert.deepEqual(t.store.readApiUsage(), { blockedOn: '2026-12-30' })
  assert.equal(t.calls, 1)
})

test('损坏当日保留暂停标记，跨重启与时钟回拨不解锁，次日本地零点恢复', async () => {
  const t = setup({ dailyCalls: 1 })
  t.store.saveApiUsage({ date: '2026-12-30', cost: -1 })
  await assert.rejects(t.call(), /暂停至明天/)
  assert.deepEqual(t.store.readApiUsage(), { blockedOn: '2026-12-30' })
  t.meter = t.reset()
  await assert.rejects(t.call(), BudgetStop)
  t.now = new Date(2026, 11, 29, 23)
  await assert.rejects(t.call(), BudgetStop)
  assert.equal(t.calls, 0)
  await assert.rejects(t.call('chat'), BudgetStop)
  assert.deepEqual(t.store.readApiUsage(), { blockedOn: '2026-12-30' })
  t.now = new Date(2026, 11, 31, 0)
  await t.call()
  assert.equal(t.store.readApiUsage().date, '2026-12-31')
  assert.equal(t.meter.snapshot().remarks, 1)
  await assert.rejects(t.call(), BudgetStop)
  await t.call('chat') // Unchecked manual chat resumes only after the integrity hold expires.
  assert.equal(t.calls, 2)
})

const today = '2026-12-30', yesterday = '2026-12-29'
const day = date => ({ date, chat: 1, remarks: 2, input: 24, output: 7, cost: 0.75, estimated: 1, unpriced: 0 })

test('多日账本坏行、日期错配、重复日期、错误锁定或数组均保护原件，跨日后保留有效历史', async () => {
  for (const bad of [
    { days: [] },
    { blockedOn: '2026-02-31', days: { [today]: day(today) } },
    { days: { [today]: { ...day(today), cost: -1 } } },
    { days: { [today]: { ...day(today), diary: '4' } } },
    { days: { [today]: day('2026-12-28') } },
    { days: { '2026-12-1': day('2026-12-01'), '2026-12-01': day('2026-12-01') } },
  ]) {
    const t = setup({ dailyCalls: 5, includeChat: true })
    if (!Array.isArray(bad.days)) bad.days[yesterday] = day(yesterday)
    const original = { version: 2, ...bad }
    let disk = structuredClone(original)
    const backups = []
    Object.assign(t.store, {
      readApiLedger: () => structuredClone(disk),
      saveApiLedger: data => { disk = structuredClone(data) },
      blockCorruptLedger: (blockedOn, days = {}) => {
        backups.push(disk)
        disk = { version: 2, blockedOn, days: structuredClone(days) }
      },
    })
    await assert.rejects(t.call('chat'), BudgetStop)
    assert.equal(disk.blockedOn, today)
    assert.equal(t.meter.ledgerSummary().status, 'blocked')
    t.settings.apiBudget.includeChat = false
    await assert.rejects(t.call('chat'), BudgetStop)
    t.meter = t.reset()
    await assert.rejects(t.call('diary'), BudgetStop)
    t.now = new Date(2026, 11, 29, 23)
    await assert.rejects(t.call(), BudgetStop)
    assert.deepEqual(backups, [original])
    assert.equal(t.calls, 0)
    t.now = new Date(2026, 11, 31)
    await t.call()
    assert.equal(disk.blockedOn, undefined)
    assert.equal(t.calls, 1)
    if (!Array.isArray(bad.days)) assert.deepEqual(disk.days[yesterday], day(yesterday))
    if (bad.blockedOn) assert.deepEqual(disk.days[today], day(today))
    assert.equal(t.reset().snapshot().remarks, 1)
  }
})

test('账本读取和写入错误只带安全提示与允许的错误码', async () => {
  const t = setup()
  const denied = () => { throw Object.assign(Error('private-path/mock.json'), { code: 'EPERM' }) }
  t.store.readApiUsage = denied
  await assert.rejects(t.call('chat'), BudgetStop)
  assert.equal(t.meter.ledgerSummary().status, 'read-error')
  assert.doesNotMatch(JSON.stringify(t.meter.ledgerSummary()), /private-path/)
  t.store.readApiUsage = () => undefined
  t.store.saveApiUsage = denied
  await t.call('chat')
  assert.equal(t.meter.ledgerSummary().status, 'write-error')
  assert.match(t.meter.snapshot().writeError, /EPERM/)
  assert.doesNotMatch(JSON.stringify([t.meter.snapshot(), t.meter.ledgerSummary()]), /private-path/)
})

test('账本表情区分缺少单价和实际达到上限，历史未计价不掩盖任一硬限制', () => {
  const empty = { ...day(today), chat: 0, remarks: 0, input: 0, output: 0, cost: 0, estimated: 0 }
  const caps = { ...defaultBudget, dailyCost: 1 }
  assert.equal(resolveLedgerMood(empty, caps), 'puzzled')
  assert.equal(resolveLedgerMood(empty, { ...caps, outputPrice: 2 }), 'normal')
  const previous = { ...day(today), unpriced: 1 }
  assert.equal(resolveLedgerMood(previous, { ...caps, inputPrice: 5 }), 'puzzled')
  for (const patch of [{ dailyCalls: 3 }, { dailyTokens: 31 }, { dailyCost: 0.75 }])
    assert.equal(resolveLedgerMood(previous, { ...caps, ...patch }), 'tense')
  assert.equal(resolveLedgerMood(previous, { ...caps, dailyCalls: 3 }, 'blocked'), 'puzzled')
})
