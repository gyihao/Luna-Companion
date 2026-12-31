// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, PlatformStatusSnapshot, WorkReport, WorkTicket } from '../shared/types'
import { currentEvent, isTicket, workSources } from '../shared/work-triggers'

const labels = { prompt: '新要求', step: '公开进展', done: '完成', error: '异常', cancel: '取消' }
const skip = {
  chat: '聊天占用', media: '观影或游戏中', focus: '专注中', limit: '达到说话上限',
  quiet: '安静或暂时避让', busy: '另有动作或气泡，过期未显示', stale: '事件过期或任务已变更',
  covered: '生成后遇到其他互动，未能显示',
  status: '状态卡打开，收起后在事件有效期内继续',
  statusExpired: '等待状态卡收起时，事件已失效',
  statusCovered: '生成期间打开了状态卡，已让位',
}
type Result = Pick<WorkReport, 'trigger' | 'reason' | 'coverage' | 'latencyMs'>
const same = (a?: WorkTicket, b?: WorkTicket) => a?.source === b?.source && a?.seq === b?.seq
const initial = (): Result => ({ trigger: '暂无', reason: '等待新的工作事件' })

// No history, prompts, task IDs or model output. Only one live diagnostic
// and aggregate counts exist. The user must request a fresh preview separately.
export class WorkDiagnostics {
  private seen = { codex: 0, antigravity: 0 }
  private counts = { received: 0, attempted: 0, generated: 0, displayed: 0 }
  private last = initial()
  private ticket?: WorkTicket
  private waiting?: Result

  reset() {
    this.last = initial()
    this.ticket = this.waiting = undefined
  }

  observe(settings: LunaSettings, snapshot: PlatformStatusSnapshot) {
    for (const source of workSources) {
      const item = snapshot[source]
      const event = item.workEvent
      if (!event || event.seq <= this.seen[source]) continue
      this.seen[source] = event.seq
      if (!settings.remarks.online || !settings.remarks.work) continue
      this.counts.received++
      this.ticket = { source, seq: event.seq }
      this.last = {
        trigger: (source === 'codex' ? 'Codex · ' : 'Antigravity · ') + labels[event.kind],
        reason: currentEvent(settings, this.ticket, item) ? '等待点评空隙' : '未选此事件、任务已变化或提醒已暂停',
      }
    }
  }

  skipped(ticket: unknown, reason: unknown) {
    if (isTicket(ticket) && same(ticket, this.ticket) && typeof reason === 'string' && Object.hasOwn(skip, reason))
      this.last.reason = skip[reason as keyof typeof skip]
  }

  begin(ticket: WorkTicket | undefined, started: number) {
    if (!ticket || !same(ticket, this.ticket)) {
      this.ticket = ticket
      this.last = { trigger: ticket ? '工作事件' : '工作间隙', reason: '等待点评' }
    }
    const row = this.last
    return {
      attempt: (coverage?: string) => {
        this.counts.attempted++
        row.reason = '生成中'
        row.coverage = coverage || '仅工作状态'
      },
      finish: (reason: string, now: number, generated = false) => {
        row.reason = reason
        if (row.coverage) row.latencyMs = Math.max(0, now - started)
        if (generated) {
          this.counts.generated++
          this.waiting = row
        }
      },
    }
  }

  shown() {
    if (!this.waiting) return
    this.waiting.reason = '已显示'
    this.waiting = undefined
    this.counts.displayed++
  }

  report(settings: LunaSettings): WorkReport {
    const p = settings.remarks
    const model = settings.activeProvider === 'gemini-api' ? settings.gemini?.model :
      settings.activeProvider === 'openai-compat' ? settings.openaiCompat?.model :
      settings.activeProvider === 'agy-cli' ? 'Antigravity CLI' : '离线'
    const disabled = !p.online || !p.work ? 'AI 工作点评未开启' :
      !settings.watchers?.announceTaskBubbles ? '任务提醒已关闭' :
      !p.chance || !settings.appearance.motionLines || settings.activeProvider === 'offline' ? '主动说话或 AI 已暂停' : ''
    return { ...this.counts, ...(disabled ? { trigger: '暂无', reason: disabled } : this.last), model }
  }
}
