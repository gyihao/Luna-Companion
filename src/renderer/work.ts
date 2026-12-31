// SPDX-License-Identifier: MPL-2.0
import type { PlatformStatusSnapshot, PlatformTask, SubagentCompletion, WorkCue } from '../shared/types'
import type { TaskEvent } from '../motion/notebook'

type Listener = (id: string, event: TaskEvent) => void
type End = Exclude<TaskEvent, 'work'>
const sources = ['codex', 'antigravity'] as const
const priority: Record<End, number> = { done: 0, cancel: 1, unknown: 2, error: 3 }

// Feed transitions directly to the actor. A very short request can start and
// finish between React renders. The first snapshot is a baseline, never a cue
// to celebrate an old result, even if the actor is still decoding its layers.
export class WorkDirector {
  private active = new Set<string>()
  private closed = new Set<string>()
  private listener?: Listener
  private subagent?: { receive(event: SubagentCompletion): void; baseline(seq: number): void }
  private completionSeq = 0
  private cue?: (signal: WorkCue) => void
  private approval = false
  private initialized = false
  private revision = -1
  private pushed = false
  private sequence = 0
  private round = 0
  private running = false
  private waiting = false

  get busy() { return this.active.size !== 0 }
  // One uninterrupted stretch of external work can span many turns and
  // providers. Chat also drives the pose but never prompts local commentary.
  get externalRound() { return this.round }
  get externalRunning() { return this.running }
  // A parallel task can still be running when another one needs a decision.
  get approvalPending() { return this.approval }
  get awaitingApproval() { return this.approval && this.awaiting }
  // Waiting is still live work. A parallel running task or an outstanding
  // chat owns the pen, even when another provider is awaiting input.
  get awaiting() {
    if (!this.waiting) return false
    for (const id of this.active) if (id.startsWith('chat/')) return false
    return true
  }

  subscribe = (listen: Listener) => {
    this.listener = listen
    for (const id of this.active) listen(id, 'work')
    return () => { if (this.listener === listen) this.listener = undefined }
  }

  subscribeSubagent = (receive: (event: SubagentCompletion) => void, baseline: (seq: number) => void) => {
    const subscription = this.subagent = { receive, baseline }
    // Rejoining actors inherit the watermark, never an old reward.
    baseline(this.completionSeq)
    return () => { if (this.subagent === subscription) this.subagent = undefined }
  }

  subscribeWorkCue = (listen: (signal: WorkCue) => void) => {
    this.cue = listen
    return () => { if (this.cue === listen) this.cue = undefined }
  }

  private start(id: string) {
    if (this.active.has(id) || this.closed.has(id)) return
    this.active.add(id)
    this.listener?.(id, 'work')
  }

  private close(id: string, outcome: End) {
    if (this.active.delete(id)) this.listener?.(id, outcome)
    this.closed.add(id)
    if (this.closed.size > 2048) this.closed.delete(this.closed.values().next().value!)
  }

  chat(requestId: string, event: TaskEvent) {
    const id = 'chat/' + requestId
    if (event === 'work') this.start(id)
    else this.close(id, event)
  }

  update(snapshot: PlatformStatusSnapshot, initial = false) {
    const revision = snapshot.revision
    if (revision !== undefined && revision <= this.revision) return false
    if (initial && this.pushed && revision === undefined) return false
    if (revision !== undefined) this.revision = revision
    if (!initial) this.pushed = true

    const cold = initial || !this.initialized
    this.initialized = true
    const previous = new Set(this.active)
    const runningIds = new Set<string>()
    this.approval = false
    const live = new Set<string>()
    let running = false
    const results = new Map<string, End>()
    for (const source of sources) {
      const item = snapshot[source]
      if (!item.connected || item.state === 'offline') continue
      for (const task of item.tasks ?? []) {
        if (!task.id) continue
        const id = source + '/' + task.id
        if (this.closed.has(id)) continue
        const state: PlatformTask['state'] = task.state
        if (state === 'running') {
          running = true
          runningIds.add(id)
        }
        if (state === 'waiting' && task.waitingKind === 'approval') this.approval = true
        if (state === 'running' || state === 'waiting') live.add(id)
        else if (this.active.has(id) || (!cold && state !== 'unknown')) {
          results.set(id, state)
        } else this.close(id, 'unknown')
      }
    }
    // Register new rounds first, including an entire short round reported in
    // one poll. Replacing a task must not insert a spurious book-away frame.
    this.running = running
    this.waiting = live.size > 0 && !running
    if (!live.size) this.round = 0
    else if (running && !this.round) this.round = ++this.sequence
    for (const id of live) this.start(id)
    for (const id of results.keys()) this.start(id)
    for (const id of this.active) {
      if (!id.startsWith('chat/') && !live.has(id) && !results.has(id)) results.set(id, 'unknown')
    }
    // If a batch has mixed outcomes, the final expression remains conservative.
    for (const [id, end] of [...results].sort((a,b) => priority[a[1]] - priority[b[1]])) this.close(id, end)
    // A child can only borrow a still-running parent's pose after all main
    // transitions. Even an ignored or unobserved completion advances the stream.
    const advance = (seq: number) => {
      if (!Number.isSafeInteger(seq) || seq <= this.completionSeq) return false
      this.completionSeq = seq
      return true
    }
    const current = (id: string) => !cold && previous.has(id) && runningIds.has(id) && this.active.has(id)
    const complete = (e: SubagentCompletion) => {
      if (!advance(e.seq)) return
      if (current(e.parentId) && e.live === true && e.outcome === 'done') this.subagent?.receive(e)
      else this.subagent?.baseline(e.seq)
    }
    if (snapshot.subagentCompletion) complete(snapshot.subagentCompletion)
    for (const e of snapshot.pulses ?? []) {
      if (e.kind === 'subagent_done') complete({ ...e, live: true, outcome: 'done' })
      else if (advance(e.seq) && (e.kind === 'quota' ? !cold && !this.busy : current(e.parentId))) this.cue?.(e)
    }
    const mark = snapshot.pulseSeq
    if (mark !== undefined && advance(mark)) this.subagent?.baseline(mark)
    return true
  }
}
