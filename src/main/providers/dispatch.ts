// SPDX-License-Identifier: MPL-2.0
import type { LedgerPurpose } from '../../shared/api-budget';
import type { ChatProvider, ChatRequest, LunaSettings, MoodId, ProviderKind } from '../../shared/types';
import { fallbackTargets } from '../../shared/engines';
import { ApiMeter, BudgetStop, UnpricedTarget } from '../api-meter';
import { compatibleRequest, geminiRequest } from './request-config';

type Attempt = {
  settings: LunaSettings;
  purpose: 'chat' | 'remarks' | 'diary';
  category?: LedgerPurpose;
  scene?: string;
  request: ChatRequest;
  backup?: ChatRequest;
  signal: AbortSignal;
  current: () => boolean;
  reserveBackup?: () => boolean;
  fallback?: (kind: ProviderKind) => void;
  delta?: (text: string, kind: ProviderKind) => void;
  mood?: (mood: MoodId, kind: ProviderKind) => void;
};

// Every attempt gets its own request, abort signal and reservation. Nothing
// from an expired attempt can become part of its successor's stream.
export class Dispatch {
  private readonly cooling = new Map<string, number>();
  constructor(private meter: ApiMeter, private adapter: (s: LunaSettings) => ChatProvider) {}

  async send(job: Attempt) {
    const { settings, purpose, request, backup, signal, current } = job;
    const targets = backup ? fallbackTargets(settings, purpose) : [];
    const offline = purpose === 'chat' && settings.activeProvider !== 'offline' && settings.fallbackToOffline;
    const attempts = [settings, ...targets];
    if (offline) attempts.push({ ...settings, activeProvider: 'offline' });
    const quotaSpent = new Error('备用调用次数已用完。');
    let failure: unknown;
    for (const target of attempts) {
      if (signal.aborted || !current()) return;
      const provider = target.activeProvider;
      const fallback = target !== settings;
      const local = provider === 'offline';
      const input = !fallback ? request : local
        ? { systemPrompt: '', messages: request.messages.slice(-1) } : backup!;
      const key = JSON.stringify([target.openaiCompat?.baseUrl, target.openaiCompat?.model]);
      if (fallback && !local && (this.cooling.get(key) ?? 0) > Date.now()) continue;
      const attempt = new AbortController();
      const stop = () => attempt.abort();
      signal.addEventListener('abort', stop, { once: true });
      // On wake a transport callback may run before the expired timer. The
      // overall queue deadline can still be live while this attempt is stale.
      // Keep generous primary timeout for remarks even when backup targets exist
      // (18s for work remarks, 12s for other remarks) instead of a 5s cliff.
      const remarkDuration = job.scene === 'work' ? 18_000 : job.scene ? 12_000 : targets.length ? 8_000 : 12_000;
      const duration = purpose === 'chat' ? 90_000 : purpose === 'diary' ? 60_000 : remarkDuration;
      const deadline = Date.now() + duration;
      const timeout = globalThis.setTimeout(stop, duration);
      const expired = () => attempt.signal.aborted || Date.now() >= deadline;
      const usable = () => !signal.aborted && !expired() && current();
      const timedOut = () => new Error('等待模型回复超时。');
      try {
        if (provider === 'openai-compat') compatibleRequest(target.openaiCompat, input);
        if (provider === 'gemini-api') geminiRequest(target.gemini, input);
        const beforeReserve = () => {
          if (!usable()) throw timedOut();
          if (fallback && !local && job.reserveBackup && !job.reserveBackup()) throw quotaSpent;
          if (fallback) job.fallback?.(provider);
          if (!usable()) throw timedOut();
        };
        const cancelled = new Promise<never>((_, reject) => attempt.signal.addEventListener('abort',
          () => reject(timedOut()), { once: true }));
        const send = () => {
          if (!usable()) throw timedOut();
          return this.adapter(target).sendStream(input,
            delta => { if (job.delta && usable()) job.delta(delta, provider); },
            attempt.signal,
            mood => { if (job.mood && usable()) job.mood(mood, provider); });
        };
        const result = await Promise.race([cancelled, this.meter.run(target, purpose, input, send, job.category, beforeReserve)]);
        if (signal.aborted || !current()) return;
        if (expired()) throw timedOut();
        if (!result.fullText.trim()) throw new Error('没有收到完整回复。');
        return { result, provider, fallback };
      } catch (error) {
        if (signal.aborted || !current()) return;
        // A quota stop is not preemption. Preserve the previous failure and
        // allow the local activity controller to choose a non-AI response.
        if (error === quotaSpent) break;
        if (fallback && !local && error instanceof UnpricedTarget) {
          failure = error;
          continue;
        }
        if (error instanceof BudgetStop) throw error;
        failure = error;
        if (fallback && !local) {
          for (const [id, until] of this.cooling) if (until <= Date.now()) this.cooling.delete(id);
          this.cooling.set(key, Date.now() + 60_000);
        }
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', stop);
        stop();
      }
    }
    throw failure;
  }
}
