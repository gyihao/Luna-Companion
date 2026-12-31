// SPDX-License-Identifier: MPL-2.0
import { backgroundPaused } from './pauses'
import type { LunaSettings, PlatformStatusItem, WorkEvent, WorkSource, WorkTicket } from './types'
import type { RemarkPreferences, WorkTrigger } from './remarks'

export const workSources = ['codex', 'antigravity'] as const
export const workEventLimits = {
  normal: { hourly: 4, progressMs: 5 * 60_000 },
  often: { hourly: 8, progressMs: 60_000 },
} as const

// The UI coalesces attempts before IPC. The main process independently applies
// the same limits using the event it observed, never a renderer-supplied kind.
export class WorkEventPace {
  private attempts: number[] = []
  private progress = { codex: -Infinity, antigravity: -Infinity }

  reserve(source: WorkSource, step: boolean, often: boolean, now: number) {
    const limit = workEventLimits[often ? 'often' : 'normal']
    this.attempts = this.attempts.filter(at => now - at < 3_600_000)
    if (this.attempts.length >= limit.hourly) return 'hourly'
    if (step && now - this.progress[source] < limit.progressMs) return 'progress'
    this.attempts.push(now)
    if (step) this.progress[source] = now
  }
}
export function selections(prefs: RemarkPreferences, source: WorkSource): WorkTrigger[] {
  return (source === 'codex' ? prefs.codexEvents : prefs.antigravityEvents) ?? []
}
export function isTicket(ticket: unknown): ticket is WorkTicket {
  if (!ticket || typeof ticket !== 'object') return false
  const { source, seq } = ticket as WorkTicket
  return workSources.includes(source) && Number.isSafeInteger(seq) && seq > 0
}

export function currentEvent(settings: LunaSettings, ticket: WorkTicket, item: PlatformStatusItem,
                             now = Date.now()): WorkEvent | undefined {
  if (!item.workEvent || !Number.isFinite(item.workEvent.at) || now < item.workEvent.at || now - item.workEvent.at >= 30_000) return
  return eligibleEvent(settings, ticket, item)
}

// A visible line uses the bubble timer. Only another step under the same
// instruction can carry it forward. This never authorizes a request.
export function mayFinishLine(settings: LunaSettings, ticket: WorkTicket, item: PlatformStatusItem) {
  const event = item.workEvent
  if (!event) return false
  if (event.seq === ticket.seq) return !!eligibleEvent(settings, ticket, item)
  return ticket.source === 'codex' && event.kind === 'step' && event.continues !== undefined &&
    ticket.seq >= event.continues && ticket.seq < event.seq &&
    !!eligibleEvent(settings, { source: ticket.source, seq: event.seq }, item)
}

function eligibleEvent(settings: LunaSettings, ticket: WorkTicket, item: PlatformStatusItem) {
  const { remarks, watchers } = settings
  const enabled = ticket.source === 'codex' ? watchers.codexEnabled : watchers.antigravityEnabled
  const event = item.workEvent
  if (backgroundPaused(settings) || !enabled || !watchers.announceTaskBubbles || !remarks.online || !remarks.work || !remarks.chance ||
      !settings.appearance.motionLines || settings.activeProvider === 'offline' || !item.connected ||
      !event || event.seq !== ticket.seq) return
  const trigger = event.kind === 'prompt' || event.kind === 'step' ? event.kind : 'result'
  if (!selections(remarks, ticket.source).includes(trigger)) return
  const live = item.tasks?.filter(t => t.state === 'running' || t.state === 'waiting') ?? []
  if (live.some(t => t.state === 'waiting')) return
  if (trigger === 'result' ? live.length : !live.some(t => t.id === event.id)) return
  return event
}
