// SPDX-License-Identifier: MPL-2.0
// One valid generation at a time, including when a transport ignores abort.
// Only maintenance work can wait. A transient event never becomes a backlog.
const priority = { chat: 0, manual: 1, event: 2, companion: 3, memory: 4, diary: 4, idle: 5 };
type Task = {
  kind: keyof typeof priority;
  key: string;
  expires: number;
  signal?: AbortSignal;
  valid: () => boolean;
};
type Slot = {
  id: string;
  rank: number;
  start(): void;
  cancel(): void;
};

export class GenerationQueue {
  private active?: Slot;
  private pending: Slot[] = [];
  private stopped = false;
  constructor(private readonly now = Date.now) {}

  private advance() {
    if (this.active || this.stopped) return;
    const next = this.pending.shift();
    if (next) {
      this.active = next;
      next.start();
    }
  }

  submit<T>(task: Task, run: (signal: AbortSignal, current: () => boolean) => Promise<T>): Promise<T | undefined> {
    const rank = priority[task.kind];
    const id = task.kind + '/' + task.key;
    const delay = task.expires - this.now();
    if (this.stopped || task.signal?.aborted || !Number.isFinite(delay) || delay <= 0 ||
        this.active?.id === id || this.pending.some(job => job.id === id) ||
        (this.active && rank >= this.active.rank && rank !== priority.memory) ||
        (this.pending.length >= 32 && rank >= priority.memory) || !task.valid()) return Promise.resolve(undefined);

    return new Promise<T | undefined>((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;
      const current = () => !settled && !this.stopped && this.active === slot &&
        !task.signal?.aborted && this.now() < task.expires && task.valid();
      const finish = (complete: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        task.signal?.removeEventListener('abort', slot.cancel);
        if (this.active === slot) this.active = undefined;
        else this.pending = this.pending.filter(entry => entry !== slot);
        complete();
        this.advance();
      };
      const slot: Slot = {
        id, rank,
        cancel: () => finish(() => { controller.abort(); resolve(undefined); }),
        start: async () => {
          try {
            if (!current()) return slot.cancel();
            const value = await run(controller.signal, current);
            if (!current()) return slot.cancel();
            finish(() => resolve(value));
          } catch (error) {
            if (!settled && (task.signal?.aborted || this.now() >= task.expires)) slot.cancel();
            else finish(() => reject(error));
          }
        },
      };
      const timer = globalThis.setTimeout(slot.cancel, Math.min(2_147_483_647, delay));
      task.signal?.addEventListener('abort', slot.cancel, { once: true });
      this.pending.push(slot);
      this.pending.sort((a, b) => a.rank - b.rank);
      if (this.active && rank < this.active.rank) this.active.cancel();
      this.advance();
    });
  }

  cancelAll() {
    for (const job of this.pending.slice()) job.cancel();
    this.active?.cancel();
  }

  close() {
    this.stopped = true;
    this.cancelAll();
  }
}
