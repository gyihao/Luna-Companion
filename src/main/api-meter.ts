// SPDX-License-Identifier: MPL-2.0
import {
  budgetReached,
  formatLocalDay,
  normalizeDayString,
  type ApiUsage,
  type DailyLedger,
  type LedgerBucket,
  type LedgerPurpose,
  type Tokens,
  type UsageLedgerFile,
  type UsageLedgerSummary,
  type UsageRangeSummary,
} from '../shared/api-budget'
import type { ChatRequest, ChatProviderResult, LunaSettings } from '../shared/types'
import type { LunaStore } from './store'

export class BudgetStop extends Error {}
// A different, explicitly authorized backup may have its own usable prices.
export class UnpricedTarget extends BudgetStop {}

function storageMessage(error: unknown, reading = false): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  const detail = typeof code === 'string' && ['EPERM', 'EACCES', 'EBUSY', 'ENOSPC', 'EROFS', 'EIO'].includes(code)
    ? '（' + code + '）' : ''
  return (reading ? '无法读取用量账本' : '无法保存用量账本') + detail + '，请检查存储空间和读写权限。'
}

type Disk = Pick<LunaStore, 'readApiUsage' | 'saveApiUsage' | 'blockCorruptUsage'> &
  Partial<Pick<LunaStore, 'readApiLedger' | 'saveApiLedger' | 'blockCorruptLedger'>>

const PURPOSES: readonly LedgerPurpose[] = ['chat', 'daily', 'work', 'media', 'autonomy', 'diary']
const MAX_DAYS = 366

function freshDay(day: string): DailyLedger {
  return { date: day, chat: 0, remarks: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0 }
}

const valid = (n: unknown): n is number => typeof n === 'number' && n >= 0 && Number.isSafeInteger(n)
const validCost = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return y * 10000 + m * 100 + d
}

function shiftDay(base: Date, deltaDays: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays)
  return formatLocalDay(d)
}

const count = (text: string) => Math.ceil(Buffer.byteLength(text, 'utf8') / 3)
const price = (n: Tokens, p: LunaSettings['apiBudget']) => (n.input * p.inputPrice + n.output * p.outputPrice) / 1e6

function sanitizeModelKey(settings: LunaSettings): string {
  const provider = settings.activeProvider
  const raw = provider === 'gemini-api' ? settings.gemini?.model : settings.openaiCompat?.model
  const cleaned = String(raw ?? 'unknown')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\\/?#&=:@]+/g, '-')
    .trim()
    .slice(0, 64)
  return `${provider}:${cleaned || 'unknown'}`
}

// Old days can be unsplit, or only have detail from partway through the
// day. Each breakdown is independently a lower bound, never extra usage.
function readBreakdown(row: DailyLedger, key: 'categories' | 'models', raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return true
  const source = raw as Record<string, unknown>
  const parts: Record<string, LedgerBucket> = {}
  const sum = { calls: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0 }
  let remarkCalls = 0
  for (const name of key === 'categories' ? PURPOSES : Object.keys(source)) {
    const entry = source[name]
    if (!entry || typeof entry !== 'object') continue
    const part = entry as Record<string, unknown>
    // A fragment may lack the fields needed to display a bucket. Don't
    // discard evidence of a missing total just because another field is absent.
    const input = valid(part.input) ? part.input : 0
    const output = valid(part.output) ? part.output : 0
    const cost = validCost(part.cost) ? part.cost : 0
    const estimated = valid(part.estimated) ? part.estimated : 0
    const unpriced = valid(part.unpriced) ? part.unpriced : 0
    const minimum = Math.max(estimated, unpriced, input || output || cost ? 1 : 0)
    const calls = valid(part.calls) ? part.calls : minimum
    if (calls < minimum) return false
    if (key === 'categories') {
      if (name === 'chat') {
        if (calls > row.chat) return false
      } else if (name === 'diary') {
        if (calls > (row.diary ?? 0)) return false
      } else {
        remarkCalls += calls
        if (remarkCalls > row.remarks) return false
      }
    }
    addBucket(sum, { calls, input, output, cost, estimated, unpriced })
    if (!name || name.length > 96 || Object.hasOwn(Object.prototype, name) ||
      !valid(part.calls) || !valid(part.input) || !valid(part.output) || !validCost(part.cost)) continue
    parts[name] = {
      calls, input, output, cost,
      ...(valid(part.estimated) ? { estimated } : {}),
      ...(valid(part.unpriced) ? { unpriced } : {}),
    }
  }
  // Reservations and settlements add the same prices in different orders.
  const rounding = Math.max(1e-9, row.cost * Number.EPSILON * 128)
  if (sum.calls > row.chat + row.remarks + (row.diary ?? 0) ||
      sum.input > row.input || sum.output > row.output || sum.cost - row.cost > rounding ||
      sum.estimated > row.estimated || sum.unpriced > row.unpriced) return false
  if (Object.keys(parts).length) row[key] = parts
  return true
}

function parseDailyRow(raw: unknown): DailyLedger | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const stored = raw as Record<string, unknown>
  const date = normalizeDayString(stored.date)
  if (!date) return undefined
  if (![stored.chat, stored.remarks, stored.diary === undefined ? 0 : stored.diary,
    stored.input, stored.output, stored.estimated, stored.unpriced].every(valid) || !validCost(stored.cost)) {
    return undefined
  }
  const row: DailyLedger = {
    date,
    chat: stored.chat as number,
    remarks: stored.remarks as number,
    input: stored.input as number,
    output: stored.output as number,
    cost: stored.cost as number,
    estimated: stored.estimated as number,
    unpriced: stored.unpriced as number,
  }
  if (typeof stored.diary === 'number' && stored.diary > 0) row.diary = stored.diary
  if (stored.legacyUnsplit === true) row.legacyUnsplit = true

  const calls = row.chat + row.remarks + (row.diary ?? 0)
  if (!valid(calls) || row.estimated > calls || row.unpriced > calls ||
    (!calls && (row.input || row.output || row.cost)) ||
    !readBreakdown(row, 'categories', stored.categories) || !readBreakdown(row, 'models', stored.models)) return undefined
  return row
}

function emptyRange(): UsageRangeSummary {
  return { calls: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0, daysWithData: 0, byPurpose: {}, byModel: {} }
}

function addBucket(target: LedgerBucket, src: LedgerBucket) {
  target.calls += src.calls
  target.input += src.input
  target.output += src.output
  target.cost = Math.max(0, target.cost + src.cost)
  target.estimated = (target.estimated ?? 0) + (src.estimated ?? 0)
  target.unpriced = (target.unpriced ?? 0) + (src.unpriced ?? 0)
}

function aggregateDays(days: Record<string, DailyLedger>, startDay: string, endDay: string): UsageRangeSummary {
  const out = emptyRange()
  const lo = dayNumber(startDay)
  const hi = dayNumber(endDay)
  for (const [date, row] of Object.entries(days)) {
    const num = dayNumber(date)
    if (num < lo || num > hi) continue
    const rowCalls = row.chat + row.remarks + (row.diary ?? 0)
    if (rowCalls > 0 || row.input > 0 || row.output > 0) out.daysWithData++
    out.calls += rowCalls
    out.input += row.input
    out.output += row.output
    out.cost = Math.max(0, out.cost + row.cost)
    out.estimated = (out.estimated ?? 0) + row.estimated
    out.unpriced = (out.unpriced ?? 0) + row.unpriced
    if (row.categories) {
      for (const key of PURPOSES) {
        const part = row.categories[key]
        if (!part) continue
        out.byPurpose[key] ??= { calls: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0 }
        addBucket(out.byPurpose[key]!, part)
      }
    }
    if (row.models) {
      for (const [modelKey, part] of Object.entries(row.models)) {
        out.byModel[modelKey] ??= { calls: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0 }
        addBucket(out.byModel[modelKey], part)
      }
    }
  }
  return out
}

// Multi-day v2 ledger stored in api-usage-ledger.json (separate from legacy
// api-usage.json so old-version rollback can never corrupt v2 data).
export class ApiMeter {
  private file?: UsageLedgerFile
  private lastWriteError?: string

  constructor(private store: Disk, private now = () => new Date()) {}

  private hasLedgerStore() {
    return typeof this.store.readApiLedger === 'function' && typeof this.store.saveApiLedger === 'function'
  }

  private persist(file: UsageLedgerFile): void {
    // Prune days older than MAX_DAYS
    const keys = Object.keys(file.days).sort()
    if (keys.length > MAX_DAYS) {
      for (const old of keys.slice(0, keys.length - MAX_DAYS)) delete file.days[old]
    }
    if (this.hasLedgerStore()) {
      this.store.saveApiLedger!(file)
    } else {
      const today = formatLocalDay(this.now())
      this.store.saveApiUsage(file.days[today] ?? freshDay(today))
    }
    this.lastWriteError = undefined
  }

  private loadFile(): UsageLedgerFile {
    const today = formatLocalDay(this.now())
    const todayNum = dayNumber(today)
    const damaged = '今日 API 统计损坏，已备份。API 生成请求暂停至明天。'

    if (this.file) return this.file

    const rawLedger = this.hasLedgerStore() ? this.store.readApiLedger!() : undefined
    if (rawLedger !== undefined) {
      const obj = (rawLedger ?? {}) as Record<string, unknown>
      const blocked = normalizeDayString(obj.blockedOn)
      if (obj.version !== 2 || !obj.days || typeof obj.days !== 'object' || Array.isArray(obj.days)) {
        this.store.blockCorruptLedger?.(today)
        throw new BudgetStop(damaged)
      }
      let damagedRow = obj.blockedOn !== undefined && !blocked
      const days: Record<string, DailyLedger> = {}
      for (const [k, v] of Object.entries(obj.days as Record<string, unknown>)) {
        const parsed = parseDailyRow(v)
        const normKey = normalizeDayString(k)
        if (!parsed || normKey !== parsed.date || days[normKey]) {
          damagedRow = true
          continue
        }
        days[normKey] = parsed
      }
      if (damagedRow) {
        // The store backs up the exact original before replacing it. Keep
        // intact rows (including today) for history after the hold expires.
        this.store.blockCorruptLedger?.(blocked && blocked > today ? blocked : today, days)
        throw new BudgetStop(damaged)
      }
      if (blocked && todayNum <= dayNumber(blocked)) throw new BudgetStop(damaged)
      this.file = { version: 2, days }
      if (blocked) {
        try { this.persist(this.file) } catch (e) { this.lastWriteError = storageMessage(e) }
      }
      return this.file
    }

    // One-time read-only migration from legacy api-usage.json (leave legacy file untouched for rollback safety).
    const legacy = this.store.readApiUsage() as (ApiUsage & { blockedOn?: string }) | null | undefined
    const migrated: UsageLedgerFile = { version: 2, days: {} }
    if (legacy !== undefined) {
      const blocked = normalizeDayString(legacy?.blockedOn)
      if (blocked && todayNum <= dayNumber(blocked)) throw new BudgetStop(damaged)
      // Only a standalone, expired v1 marker means there is no row to import.
      if (!blocked || Object.keys(legacy ?? {}).length > 1) {
        const parsed = legacy?.blockedOn !== undefined && !blocked ? undefined : parseDailyRow(legacy)
        if (!parsed) {
          this.store.blockCorruptUsage(today)
          if (this.hasLedgerStore()) {
            try { this.store.saveApiLedger!({ version: 2, blockedOn: today, days: {} }) } catch { /* ignore */ }
          }
          throw new BudgetStop(damaged)
        }
        parsed.legacyUnsplit = true
        migrated.days[parsed.date] = parsed
      }
      if (this.hasLedgerStore()) {
        try { this.persist(migrated) } catch (e) { this.lastWriteError = storageMessage(e) }
      }
    }
    this.file = migrated
    return migrated
  }

  private ensureDay(file: UsageLedgerFile, day: string): DailyLedger {
    if (!file.days[day]) file.days[day] = freshDay(day)
    return file.days[day]
  }

  // Retry only a known, validated in-memory ledger. Never turn a failed
  // read or a corruption hold into a new day, or send a model probe.
  retryWrite(): void {
    if (!this.file || !this.lastWriteError) return
    try { this.persist(this.file) } catch (error) { this.lastWriteError = storageMessage(error) }
  }

  snapshot(): ApiUsage {
    const file = this.loadFile()
    const today = formatLocalDay(this.now())
    const row = this.ensureDay(file, today)
    const { date, input, output, cost, estimated, unpriced, chat, remarks, diary, categories, models, legacyUnsplit } = row
    return {
      date, input, output, cost, estimated, unpriced, chat, remarks,
      ...(diary ? { diary } : {}),
      ...(categories ? { categories: structuredClone(categories) } : {}),
      ...(models ? { models: structuredClone(models) } : {}),
      ...(legacyUnsplit ? { legacyUnsplit: true } : {}),
      ...(this.lastWriteError ? { writeError: this.lastWriteError } : {}),
    }
  }

  ledgerSummary(): UsageLedgerSummary {
    const nowDate = this.now()
    const todayDate = formatLocalDay(nowDate)
    const yesterdayDate = shiftDay(nowDate, -1)
    const last7Start = shiftDay(nowDate, -6)
    const last30Start = shiftDay(nowDate, -29)
    const monthStart = `${todayDate.slice(0, 7)}-01`
    try {
      const file = this.loadFile()
      const today = structuredClone(this.ensureDay(file, todayDate))
      if (this.lastWriteError) today.writeError = this.lastWriteError
      return {
        status: this.lastWriteError ? 'write-error' : 'ok',
        todayDate,
        ...(this.lastWriteError ? { writeError: this.lastWriteError } : {}),
        today,
        yesterday: aggregateDays(file.days, yesterdayDate, yesterdayDate),
        last7d: aggregateDays(file.days, last7Start, todayDate),
        last30d: aggregateDays(file.days, last30Start, todayDate),
        thisMonth: aggregateDays(file.days, monthStart, todayDate),
      }
    } catch (error) {
      return {
        status: error instanceof BudgetStop ? 'blocked' : 'read-error',
        todayDate,
        writeError: error instanceof BudgetStop ? error.message : storageMessage(error, true),
        today: freshDay(todayDate),
        yesterday: emptyRange(),
        last7d: emptyRange(),
        last30d: emptyRange(),
        thisMonth: emptyRange(),
      }
    }
  }

  async run(
    settings: LunaSettings,
    kind: 'chat' | 'remarks' | 'diary',
    req: ChatRequest,
    send: () => Promise<ChatProviderResult>,
    categoryOverride?: LedgerPurpose,
    beforeReserve?: () => void,
  ) {
    const p = settings.apiBudget
    const unmetered = () => { beforeReserve?.(); return send() }
    if (!p || !['gemini-api', 'openai-compat'].includes(settings.activeProvider)) return unmetered()
    const limited = kind === 'diary' || (kind === 'remarks' || p.includeChat) && !!(p.dailyCalls || p.dailyTokens || p.dailyCost)
    let file: UsageLedgerFile
    try {
      file = this.loadFile()
    } catch (error) {
      // A damaged ledger is different from reaching an optional spending cap.
      // Never turn it into unrecorded spend via a manual or backup request.
      if (error instanceof BudgetStop) throw error
      throw new BudgetStop('无法读取预算统计，已暂停 API 生成请求。')
    }

    // Capture originating local date so requests finishing past midnight reconcile onto startDay.
    const startDay = formatLocalDay(this.now())
    const row = this.ensureDay(file, startDay)

    const estimate = {
      input: count(req.systemPrompt) + req.messages.reduce((sum, m) => sum + count(m.text) + 5 + (m.imageDataUrl ? 1024 : 0), 5),
      output: kind === 'diary' ? 1024 : kind === 'chat' ? 512 : settings.activeProvider === 'gemini-api' ||
        /reason|think/i.test(settings.openaiCompat?.model ?? '') ? 512 : 128,
    }
    const blocked = budgetReached(row, p)
    if (limited && (blocked || p.dailyTokens && row.input + row.output + estimate.input + estimate.output > p.dailyTokens ||
      p.dailyCost && row.cost + price(estimate, p) > p.dailyCost))
      throw new BudgetStop('今日 API 预算不足，' + (blocked || '预计本次请求将超过上限') + '。')

    const unpriced = !(p.inputPrice || p.outputPrice)
    if (limited && p.dailyCost && unpriced) throw new UnpricedTarget('今日 API 预算不足，请先填写模型单价。')
    beforeReserve?.()
    const bucket: LedgerPurpose = categoryOverride ?? (kind === 'remarks' ? p.channel ?? 'daily' : kind)
    const modelKey = sanitizeModelKey(settings)

    const categories = row.categories ??= {}
    const part = categories[bucket] ??= { calls: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0 }
    const models = row.models ??= {}
    const modelPart = models[modelKey] ??= { calls: 0, input: 0, output: 0, cost: 0, estimated: 0, unpriced: 0 }

    part.calls++
    modelPart.calls++
    row[kind] = (row[kind] ?? 0) + 1
    row.estimated++
    part.estimated = (part.estimated ?? 0) + 1
    modelPart.estimated = (modelPart.estimated ?? 0) + 1
    if (unpriced) {
      row.unpriced++
      part.unpriced = (part.unpriced ?? 0) + 1
      modelPart.unpriced = (modelPart.unpriced ?? 0) + 1
    }

    const adjust = (sign: number, n: Tokens) => {
      const deltaCost = sign * price(n, p)
      row.input += sign * n.input
      row.output += sign * n.output
      row.cost = Math.max(0, row.cost + deltaCost)
      part.input += sign * n.input
      part.output += sign * n.output
      part.cost = Math.max(0, part.cost + deltaCost)
      modelPart.input += sign * n.input
      modelPart.output += sign * n.output
      modelPart.cost = Math.max(0, modelPart.cost + deltaCost)
    }

    adjust(1, estimate)
    try {
      this.persist(file)
    } catch (error) {
      this.lastWriteError = storageMessage(error)
      if (limited) {
        adjust(-1, estimate)
        row[kind] = (row[kind] ?? 1) - 1
        if (--part.calls === 0) delete categories[bucket]
        if (--modelPart.calls === 0) delete models[modelKey]
        row.estimated--
        if (part.estimated) part.estimated--
        if (modelPart.estimated) modelPart.estimated--
        if (unpriced) {
          row.unpriced--
          if (part.unpriced) part.unpriced--
          if (modelPart.unpriced) modelPart.unpriced--
        }
        throw new BudgetStop('无法保存预算统计，已暂停受限请求。')
      }
    }

    const result = await send()
    const usage = result.usage
    const measured = usage && valid(usage.input) && valid(usage.output) && usage.input + usage.output > 0
    adjust(-1, estimate)
    adjust(1, measured ? usage : {
      input: estimate.input,
      output: Math.max(count(result.fullText), result.estimatedOutput ?? 0),
    })
    if (measured) {
      row.estimated = Math.max(0, row.estimated - 1)
      if (part.estimated) part.estimated = Math.max(0, part.estimated - 1)
      if (modelPart.estimated) modelPart.estimated = Math.max(0, modelPart.estimated - 1)
    }
    try {
      this.persist(file)
    } catch (error) {
      this.lastWriteError = storageMessage(error)
    }
    return result
  }
}
