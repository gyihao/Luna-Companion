// SPDX-License-Identifier: MPL-2.0
import { lunaLine, type LunaVoice } from './persona'
import { budgetBlock, type ApiBudget, type ApiUsage } from './api-budget'
export function formatYuan(n: number): string {
  if (n > 0 && n < .005) return '不足 0.01 元'
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' 元'
}

export function estimateYuan(n: number) {
  const cost = formatYuan(n)
  return cost.startsWith('不足') ? cost : '约 ' + cost
}

// The popup and Luna's spoken summary use the same local snapshot.
export function quickUsage(u: ApiUsage, budget: ApiBudget, persona: LunaVoice = { userTitle: '朝日' }) {
  const amount = (n: number) => n.toLocaleString('zh-CN')
  const limit = (n: number) => n > 0 ? amount(n) : '不限'
  const warning = budgetBlock(u, budget)
  const calls = u.chat + u.remarks + (u.diary ?? 0)
  const unpriced = u.unpriced === calls && calls > 0 && !u.cost
  const cost = formatYuan(u.cost)
  const estimate = estimateYuan(u.cost)
  const count = amount(calls) + ' 次'
  const say = (warm: string, classic: string, gentle: string) => lunaLine(persona, warm, classic, gentle)
  const total = !calls ? '今天还没动过这笔预算' : unpriced ? '今天 ' + count + '，还没计价'
    : u.unpriced ? '今天 ' + count + '，已计价的部分' + estimate : '今天 ' + count + '，' + estimate
  const omitted = amount(u.unpriced) + ' 笔没标价'
  const speech = warning === '请先填写模型单价'
    ? say('单价那一栏还空着呢。{user}，替我填上，好吗？', '单价都没填，难道要我猜吗，{user}？', '先把单价填上吧，{user}。我再替你算。')
    : warning ? total + '。' + say('到上限了，陪我喝杯茶吧。', '上限可是你定的，不许耍赖。', '到上限了。歇一会儿，我陪你。')
    : !calls ? say('今天的账本还是空的呢。{user}，在等我先开口吗？', '今天一笔也没有。怎么，连空白页也要我亲自核对？', '今天的账页还空着呢。要陪我聊聊吗？')
    : unpriced ? say('数过了，今天 ' + count + '。单价没记，我可不乱猜。', '今天 ' + count + '。单价空着，叫我怎么算呢？', '今天 ' + count + '。没记单价的，我替你留白了。')
    : u.unpriced ? say(
      '今天 ' + count + '，' + omitted + '。余下的' + estimate + '，我可没算漏哦。',
      '今天 ' + count + '，' + omitted + '。其余' + estimate + '。这下放心了？',
      '今天 ' + count + '，' + omitted + '。其余' + estimate + '，我替你记下了。')
    : say('呵呵，' + total + '。我记得很清楚吧？', total + '。怎么，还想查我的账？', total + '。放心，我替你记着呢。')
  return {
    speech,
    rows: [
      ['请求次数', amount(calls) + ' / ' + limit(budget.dailyCalls)],
      ['Token', amount(u.input + u.output) + ' / ' + limit(budget.dailyTokens)],
      [u.unpriced && !unpriced ? '已计价部分' : '估算费用',
        (unpriced ? '未计价' : cost) + ' / ' + (budget.dailyCost ? formatYuan(budget.dailyCost) : '不限')],
    ],
    details: [
      '聊天 ' + u.chat + ' 次 · AI 吐槽 ' + u.remarks + ' 次' + (u.diary ? ' · 手账 ' + u.diary + ' 次' : ''),
      '输入 ' + amount(u.input) + ' · 输出 ' + amount(u.output) + ' Token',
      ...(u.estimated || u.unpriced ? [u.estimated + ' 次估算 · ' + u.unpriced + ' 次未计价'] : []),
      ...(warning === '请先填写模型单价' ? ['设有费用上限，未填单价的受限请求将暂停。'] :
        warning ? [warning + (budget.includeChat ? '，聊天、吐槽与手账写作已暂停' : '，仅暂停 AI 吐槽与手账写作')] : []),
      '本机今日累计，不代表账户余额。',
    ],
  }
}
