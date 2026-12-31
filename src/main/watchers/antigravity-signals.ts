// SPDX-License-Identifier: MPL-2.0
type Phase = 'planning' | 'execution' | 'verification';
type ToolResult = {
  event: 'PostToolUse';
  failed: boolean;
  call?: string;
  phase?: Phase;
};
export type Hook = { id: string; timestamp: number } & (ToolResult | {
  event: 'Stop';
  result: 'done' | 'error' | 'cancel' | 'unknown';
});

// One history per observed main round. No tool inputs, names or error text.
export class ToolHistory {
  private calls = new Set<string>();
  private lastAt = -Infinity;
  private lastFailure = -Infinity;
  private lastWarning = -Infinity;
  private reviewing = false;
  private phase?: Phase;
  private lastPhaseAt = -Infinity;

  constructor(readonly started: number) {}

  observe(input: ToolResult & { timestamp: number }): 'tool_errors' | 'recovered' | 'phase' | undefined {
    const { timestamp: at, failed, call, phase } = input;
    if (typeof failed !== 'boolean' || at < this.lastAt) return;
    if (call !== undefined) {
      if (typeof call !== 'string' || !/^[a-f0-9]{16}$/.test(call) || this.calls.has(call)) return;
      this.calls.add(call);
      if (this.calls.size > 128) this.calls.delete(this.calls.values().next().value!);
    } else if (at === this.lastAt) return;
    this.lastAt = at;
    if (failed) {
      // A host without call ids cannot prove two distinct failures.
      const streak = Boolean(call) && at - this.lastFailure <= 30_000;
      this.lastFailure = call ? at : -Infinity;
      if (!streak || this.reviewing || at - this.lastWarning < 45_000) return;
      this.lastWarning = at;
      this.reviewing = true;
      return 'tool_errors';
    }
    this.lastFailure = -Infinity;
    const recovering = this.reviewing;
    this.reviewing = false;
    if (phase === 'planning' || phase === 'execution' || phase === 'verification') {
      const changed = this.phase && this.phase !== phase;
      this.phase = phase;
      if (!recovering && changed && at - this.started >= 90_000 && at - this.lastPhaseAt >= 180_000) {
        this.lastPhaseAt = at;
        return 'phase';
      }
    }
    if (recovering) return 'recovered';
  }
}
