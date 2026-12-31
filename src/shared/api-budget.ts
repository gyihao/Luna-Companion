// SPDX-License-Identifier: MPL-2.0
import type { Channel } from './remark-routing'
export type Tokens = { input: number; output: number }
export type LedgerPurpose = Channel | 'chat' | 'diary' | 'autonomy'
export type LedgerMood = 'normal' | 'happy' | 'tense' | 'puzzled'
export type LedgerStatus = 'ok' | 'blocked' | 'read-error' | 'write-error'

export interface LedgerBucket extends Tokens {
  calls: number
  cost: number
  estimated?: number
  unpriced?: number
}

export interface ApiBudget {
  // Transient, selected in the main process for each request.
  channel?: Channel
  inputPrice: number
  outputPrice: number
  dailyCost: number
  dailyCalls: number
  dailyTokens: number
  includeChat: boolean
}
export type ApiUsage = Tokens & {
  categories?: Partial<Record<LedgerPurpose, Tokens & { calls: number; cost: number; estimated?: number; unpriced?: number }>>
  models?: Record<string, LedgerBucket>
  diary?: number
  date: string
  chat: number
  remarks: number
  estimated: number
  unpriced: number
  cost: number
  legacyUnsplit?: boolean
  writeError?: string
}

export interface DailyLedger extends ApiUsage {}

export interface UsageLedgerFile {
  version: 2
  blockedOn?: string
  days: Record<string, DailyLedger>
}

export interface UsageRangeSummary extends LedgerBucket {
  daysWithData: number
  byPurpose: Partial<Record<LedgerPurpose, LedgerBucket>>
  byModel: Record<string, LedgerBucket>
}

export interface UsageLedgerSummary {
  status: LedgerStatus
  todayDate: string
  writeError?: string
  today: DailyLedger
  yesterday: UsageRangeSummary
  last7d: UsageRangeSummary
  last30d: UsageRangeSummary
  thisMonth: UsageRangeSummary
}

export function formatLocalDay(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function normalizeDayString(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(value)) return undefined
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return undefined
  return formatLocalDay(date)
}

export function resolveLedgerMood(
  usage: ApiUsage | null | undefined,
  budget: ApiBudget,
  status: LedgerStatus = 'ok',
): LedgerMood {
  if (status !== 'ok' || !usage || usage.writeError) return 'puzzled'
  if (budgetReached(usage, budget)) return 'tense'
  if (budget.dailyCost > 0 && (usage.unpriced > 0 || !(budget.inputPrice || budget.outputPrice))) return 'puzzled'

  const hasCap = budget.dailyCalls > 0 || budget.dailyTokens > 0 || budget.dailyCost > 0
  const totalCalls = usage.chat + usage.remarks + (usage.diary ?? 0)
  const totalTokens = usage.input + usage.output

  if (hasCap) {
    const ratios = [
      budget.dailyCalls > 0 ? totalCalls / budget.dailyCalls : 0,
      budget.dailyTokens > 0 ? totalTokens / budget.dailyTokens : 0,
      budget.dailyCost > 0 ? usage.cost / budget.dailyCost : 0,
    ]
    const maxRatio = Math.max(...ratios)
    if (maxRatio >= 0.8) return 'tense'
    if (totalCalls > 0 && maxRatio < 0.5) return 'happy'
    return 'normal'
  }

  // No budget caps configured: NEVER trigger tense regardless of call volume.
  if (totalCalls > 0 && usage.unpriced === 0) return 'happy'
  return 'normal'
}
export const defaultBudget: ApiBudget = {
  inputPrice: 0, outputPrice: 0, dailyCost: 0, dailyCalls: 0, dailyTokens: 0, includeChat: false,
}

export function normalizeBudget(raw?: Partial<ApiBudget>): ApiBudget {
  const read = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.min(n, 1e12) : 0
  const cost = read(raw?.dailyCost)
  return {
    inputPrice: read(raw?.inputPrice), outputPrice: read(raw?.outputPrice),
    dailyCost: cost ? Math.max(1, Math.round((cost + Number.EPSILON) * 100)) / 100 : 0, dailyCalls: Math.floor(read(raw?.dailyCalls)),
    dailyTokens: Math.floor(read(raw?.dailyTokens)), includeChat: raw?.includeChat === true,
  }
}

export function budgetReached(used: ApiUsage, prefs: ApiBudget) {
  if (prefs.dailyCalls && used.chat + used.remarks + (used.diary ?? 0) >= prefs.dailyCalls) return '请求次数已达上限'
  if (prefs.dailyTokens && used.input + used.output >= prefs.dailyTokens) return '估算用量已达上限'
  if (prefs.dailyCost && used.cost >= prefs.dailyCost) return '估算费用已达上限'
  return ''
}

export function budgetBlock(used: ApiUsage, prefs: ApiBudget) {
  return budgetReached(used, prefs) ||
    (prefs.dailyCost && !(prefs.inputPrice || prefs.outputPrice) ? '请先填写模型单价' : '')
}
