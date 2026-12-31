// SPDX-License-Identifier: MPL-2.0
import { backgroundPaused } from '../shared/pauses'
import { useEffect, useRef } from 'react'
import type { LunaSettings, PlatformStatusSnapshot, WorkSource, WorkTicket } from '../shared/types'
import { currentEvent, selections, WorkEventPace, workSources } from '../shared/work-triggers'

export function usesWorkEvents(settings: LunaSettings, status: PlatformStatusSnapshot | null) {
  const prefs = settings.remarks
  return !backgroundPaused(settings) && prefs.online && prefs.work && prefs.chance > 0 && settings.activeProvider !== 'offline' &&
    workSources.some(s => selections(prefs, s).length && status?.[s].connected &&
      status[s].tasks?.some(t => t.state === 'running'))
}

type Options = {
  settings: LunaSettings
  status: PlatformStatusSnapshot | null
  initial: boolean
  blocked(): boolean
  blockReason?(): string
  statusOpen: boolean
  occupied(): boolean
  serial(): number
  display(text: string | null, ticket: WorkTicket): void
}

// Coalesce bursts per source. Keep only an opaque sequence number, never
// task text. Reading a stored snapshot or changing preferences isn't an event.
export function useWorkRemarks(options: Options) {
  const live = useRef(options)
  live.current = options
  const seen = useRef({ codex: 0, antigravity: 0 })
  const pending = useRef(new Map<WorkSource, WorkTicket>())
  const attempts = useRef(new WorkEventPace())
  const busy = useRef(false)
  const { status, settings } = options
  useEffect(() => {
    if (!status) return
    const queue = pending.current
    for (const source of workSources) {
      const seq = status[source].workEvent?.seq
      if (!seq || seq <= seen.current[source]) continue
      seen.current[source] = seq
      const ticket = { source, seq }
      queue.delete(source)
      if (options.initial || !currentEvent(settings, ticket, status[source])) continue
      if (options.blocked()) window.luna.workSkipped?.(ticket, options.blockReason?.() ?? 'quiet')
      else queue.set(source, ticket)
    }
  }, [status])
  useEffect(() => {
    if (!status || !pending.current.size) return
    if (options.blocked()) {
      for (const ticket of pending.current.values())
        window.luna.workSkipped?.(ticket, options.blockReason?.() ?? 'quiet')
      pending.current.clear()
      return
    }
    let stopped = false
    let timer: number
    let notified = false
    async function run() {
      if (stopped) return
      const queue = pending.current
      const before = live.current
      for (const ticket of queue.values()) {
        if (before.blocked() || !before.status || !currentEvent(before.settings, ticket, before.status[ticket.source])) {
          window.luna.workSkipped?.(ticket, before.statusOpen ? 'statusExpired' : before.occupied() ? 'busy' : 'stale')
          queue.delete(ticket.source)
          continue
        }
        if (before.statusOpen) {
          if (!notified) window.luna.workSkipped?.(ticket, 'status')
          notified = true
          break
        }
        if (busy.current || before.occupied()) break
        queue.delete(ticket.source)
        if (before.settings.guide?.adaptive && attempts.current.reserve(ticket.source,
            before.status[ticket.source].workEvent?.kind === 'step', before.settings.guide.workRate === 'often', performance.now())) {
          window.luna.workSkipped?.(ticket, 'limit')
          continue
        }
        busy.current = true
        const serial = before.serial()
        try {
          const text = await window.luna.generateRemark('work', ticket).catch(() => null)
          const after = live.current
          if (after.status && after.serial() === serial && !after.blocked() && !after.occupied() &&
              currentEvent(after.settings, ticket, after.status[ticket.source])) after.display(text, ticket)
          else if (after.statusOpen) window.luna.workSkipped?.(ticket, 'statusCovered')
          else if (text) window.luna.workSkipped?.(ticket, 'covered')
        } finally { busy.current = false }
        break
      }
      if (!stopped && queue.size) timer = window.setTimeout(run, 400)
    }
    timer = window.setTimeout(run, 160)
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [status?.codex.workEvent?.seq, status?.antigravity.workEvent?.seq, settings, options.blocked(), options.statusOpen])
  useEffect(() => () => { pending.current.clear() }, [])
}
