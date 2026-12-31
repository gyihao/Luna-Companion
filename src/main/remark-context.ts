// SPDX-License-Identifier: MPL-2.0
import type { EntertainmentSession } from '../shared/entertainment'
import type { RemarkScene, WorkTrigger } from '../shared/remarks'
import { currentEvent, selections } from '../shared/work-triggers'
import type { LunaSettings, PlatformStatusItem, WorkTicket } from '../shared/types'

export type ContextReader = (scene: RemarkScene, settings: LunaSettings, ticket?: WorkTicket) =>
  { key: string; trigger?: WorkTrigger; detail?: string; situation?: string; coverage?: string; used?: { goal: boolean; progress: boolean } } | undefined
interface TaskSource {
  getStatus(): PlatformStatusItem
  taskHint(id?: string): string | undefined
  taskHintVersion(): number
  stepHint?(id?: string): string | undefined
  stepHintVersion?(): number
  recentWork?(id: string): { goal?: string; step?: string } | undefined
}
function label(value?: string) {
  if (!value || /[\p{C}<>]|(?:https?|file):|[\\/]|@|[a-zA-Z0-9_-]{25,}/u.test(value)) return ''
  return value.trim().slice(0, 80)
}

// Only trusted main-process state may contribute a short label. A renderer
// can select a category but cannot supply a title or a prompt.
export function remarkContext(scene: RemarkScene, settings: LunaSettings, session: EntertainmentSession,
                              codex: TaskSource, agy: TaskSource, ticket?: WorkTicket) {
  const prefs = settings.remarks
  const api = settings.activeProvider === 'gemini-api' || settings.activeProvider === 'openai-compat'
  const { signal, manual } = session
  const actual = signal.game ? 'game' : manual || (signal.video ? 'video' : signal.music ? 'music' : undefined)
  if (scene === 'work') {
    if (!prefs.work || (actual && !(ticket && actual === 'music')) || !settings.watchers.announceTaskBubbles) return
    const sources = [
      { enabled: settings.watchers.codexEnabled, read: prefs.readCodex, source: codex, name: 'Codex' },
      { enabled: settings.watchers.antigravityEnabled, read: prefs.readAntigravity, source: agy, name: 'Antigravity' },
    ].filter(item => item.enabled)
    const running = sources.flatMap(item => {
      const state = item.source.getStatus()
      if (!state.connected) return []
      return (state.tasks ?? []).filter(t => t.state === 'running' || t.state === 'waiting')
        .map(task => ({ ...item, task }))
    })
    if (running.some(t => t.task.state === 'waiting')) return
    if (ticket) {
      const isCodex = ticket.source === 'codex'
      const source = isCodex ? codex : agy
      const event = currentEvent(settings, ticket, source.getStatus())
      if (!event) return
      const situation = (isCodex ? 'Codex' : 'Antigravity') + ({
        prompt: isCodex ? ' 收到用户的新要求' : ' 开始新一轮工作或收到用户手写的简述',
        step: isCodex ? ' 更新了工作进展' : ' 的本轮工作有更新',
        done: ' 已完成本轮工作', error: ' 这次遇到了错误', cancel: ' 本轮已取消',
      })[event.kind]
      const result = event.kind === 'done' || event.kind === 'error'
      // A local multi-line excerpt always needs the extra sharing grant. Without
      // combination, each Codex excerpt belongs only to its own trigger.
      const combine = prefs.shareCodexContext === true
      const codexText = api && isCodex && (!prefs.readCodexGoals || combine)
      const canGoal = prefs.shareWork && event.kind !== 'cancel' && (isCodex
        ? codexText && prefs.readCodex && (event.kind === 'prompt' || combine)
        : api && prefs.readAntigravity)
      const canStep = codexText && prefs.readCodexSteps && prefs.shareCodexSteps &&
        (event.kind === 'step' || (combine && result))
      const finished = result && (canGoal || canStep) ? source.recentWork?.(event.id) : undefined
      const goal = canGoal ? (result ? finished?.goal : source.taskHint(event.id)) : undefined
      const update = canStep ? (result ? finished?.step : source.stepHint?.(event.id)) : undefined
      const parts: string[] = []
      if (goal) parts.push('本轮目标：' + goal)
      if (update) parts.push('最新进展：' + update)
      const detail = parts.join('\n')
      const coverage = !api ? '当前引擎仅支持状态' :
        event.kind === 'cancel' ? '已取消，仅用状态' : !canGoal && !canStep ? '未授权此事件的摘要' :
        goal && update ? '任务目标和公开进展' : goal ? '任务目标' : update ? '公开进展' :
        '摘要未取得、已过期或被过滤'
      const trigger: WorkTrigger = event.kind === 'prompt' || event.kind === 'step' ? event.kind : 'result'
      return {
        key: JSON.stringify([ticket.source, event.seq, event.id, event.kind, !!goal, !!update,
          canStep && event.kind !== 'step' && source.stepHintVersion?.(), canGoal && source.taskHintVersion()]),
        trigger, situation, detail: detail || undefined, coverage, used: { goal: !!goal, progress: !!update },
      }
    }
    if (!running.length || running.some(t => selections(prefs, t.source === codex ? 'codex' : 'antigravity').length)) return
    const first = running[0]
    // Random reading breaks have no progress event or trusted task selector.
    const hint = running.length === 1 && api && prefs.shareWork && first.read &&
      (first.source !== codex || !prefs.readCodexGoals || prefs.shareCodexContext)
      ? first.source.taskHint(first.task.id) : undefined
    return {
      key: JSON.stringify(running.map(t => [t.name, t.task.id, t.source.taskHintVersion(), !!hint])),
      detail: hint ? '本轮目标：' + hint : undefined,
      coverage: hint ? '任务目标' : '仅工作状态',
      used: { goal: !!hint, progress: false },
    }
  }
  if (scene === 'idle' || scene === 'companion') return actual ? undefined : { key: scene }
  if (!prefs.scenes || scene !== actual) return
  const media = settings.entertainment.metadata && signal.metadata?.scene === scene ? signal.metadata : undefined
  const game = scene === 'game'
  const detail = !api ? undefined : game ? prefs.shareGame && label(signal.gameName) :
    prefs.shareMedia && media && [label(media.title), label(media.artist)].filter(Boolean).join(' · ')
  return { key: JSON.stringify([scene, manual, game ? signal.gameName : media, !!detail]), detail: detail || undefined }
}
