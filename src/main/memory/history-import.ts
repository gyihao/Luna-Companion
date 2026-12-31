// SPDX-License-Identifier: MPL-2.0
import { randomUUID } from 'node:crypto';
import type { HistoryCandidate, JournalAction, JournalView } from '../../shared/journal';
import { memoryAccess } from '../../shared/memory-policy';
import { dayTime, localDay } from '../../shared/schedule';
import type { LunaStore } from '../store';
import type { MemoryEntry, MemoryOrigin, SharedMemory } from './index';
import { evidence, privateTurn, reference } from './companion';

type Scope = Extract<JournalAction, { type: 'preview' }>;
type Choice = Extract<JournalAction, { type: 'import' }>;
type Candidate = { origin: MemoryOrigin; entry: MemoryEntry & Pick<HistoryCandidate, 'kind'> };
type History = Pick<LunaStore, 'getSettings' | 'threadId' | 'generationVersion' | 'getHistory' | 'getLegacyHistory'>;
const lifetime = 600_000;

// All date bounds refer to the local calendar. Old transcripts have instants,
// not historical timezone names. Never invent the timezone of a past trip.
export function validDay(day: string) {
  return typeof day === 'string' && Number.isFinite(dayTime(day, '12:00'));
}

export class HistoryImport {
  private pending?: {
    token: string; scope: Scope; version: number; thread: string; at: number;
    choices: Map<string, Candidate>;
  };
  private timeout?: NodeJS.Timeout;

  constructor(private readonly store: History, private readonly memory: SharedMemory,
              private readonly now = Date.now) {}

  cancel() {
    clearTimeout(this.timeout);
    this.pending = undefined;
  }

  private candidates(scope: Scope) {
    const now = this.now();
    const policy = memoryAccess(this.store.getSettings(), 'chat');
    const { archive, from, to } = scope;
    if (!policy.remember || scope.localOnly !== true || (archive !== 'current' && archive !== 'legacy') ||
        !validDay(from) || !validDay(to) || from > to || to > localDay(now) ||
        Date.parse(to) - Date.parse(from) > 365 * 86400000) return;
    // Read exactly one explicitly selected archive. No directory listing or service calls.
    const current = archive === 'current';
    const threadId = current ? this.store.threadId : undefined;
    const rows = current ? this.store.getHistory().messages : this.store.getLegacyHistory();
    const result: Candidate[] = [];
    const seen = new Set<string>();
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (!row || row.role !== 'user' || row.error || row.temporary || row.localOnly || row.imageDataUrl ||
          typeof row.id !== 'string' || !row.id || row.id.length > 160 ||
          typeof row.text !== 'string' || row.text.length > 96 || privateTurn.test(row.text.normalize('NFKC'))) continue;
      const at = row.createdAt;
      if (!Number.isSafeInteger(at) || at < 0 || at > now || now - at >= policy.days * 86400000) continue;
      const day = localDay(at);
      if (day < from || day > to) continue;
      const item = evidence(undefined, row.text.trim(), at);
      if (!item || (item.kind !== 'statement' && item.kind !== 'plan' && item.kind !== 'wish')) continue;
      const ref = reference(threadId ?? 'legacy', current ? row.id.replace(/^user-/, '') : row.id);
      if (seen.has(ref)) continue;
      seen.add(ref);
      result.push({
        origin: { source: 'chat', evidence: 'user', at, offsetMinutes: -new Date(at).getTimezoneOffset(),
          ref, ...(threadId ? { threadId } : {}) },
        entry: { kind: item.kind, summary: item.summary },
      });
    }
    const choices: Candidate[] = [];
    for (let start = 0; start < result.length && choices.length < 100; start += 100) {
      const batch = result.slice(start, start + 100);
      const permitted = this.memory.canImport(batch.map(item => item.origin));
      choices.push(...batch.filter((_, i) => permitted[i]));
    }
    return choices.slice(0, 100);
  }

  preview(scope: Scope): JournalView {
    this.cancel();
    const candidates = this.candidates(scope);
    if (!candidates) return { entries: [], notice: '请先保存聊天记忆权限，再选择不超过 366 天且截至今天的范围。' };
    const choices = new Map<string, Candidate>();
    const items = candidates.map(candidate => {
      const key = randomUUID();
      choices.set(key, candidate);
      return { key, day: localDay(candidate.origin.at), kind: candidate.entry.kind, summary: candidate.entry.summary };
    });
    const token = randomUUID();
    if (choices.size) {
      this.pending = { token, scope: { ...scope }, at: this.now(), choices,
        version: this.store.generationVersion, thread: this.store.threadId };
      this.timeout = setTimeout(() => this.cancel(), lifetime);
      this.timeout.unref();
    }
    return { entries: [], preview: { items, token }, notice: items.length
      ? '仅在本机预览。最多显示最近 100 条候选，确认后才写入。'
      : '所选范围内没有可导入的新内容。已排除过期、敏感、带图、不记及已处理的消息。' };
  }

  confirm(action: Choice) {
    const pending = this.pending;
    this.cancel();
    if (!pending || pending.token !== action.token || pending.thread !== this.store.threadId ||
        pending.version !== this.store.generationVersion || this.now() < pending.at ||
        this.now() - pending.at >= lifetime || !Array.isArray(action.keys) || !action.keys.length ||
        action.keys.length > 100 || new Set(action.keys).size !== action.keys.length ||
        !action.keys.every(key => pending.choices.has(key))) return 0;
    // Neither summaries nor storage ids from the renderer are trusted. Re-read
    // only the chosen scope to reject a changed transcript, expiry or revocation.
    const current = new Set(this.candidates(pending.scope)?.map(item => JSON.stringify(item)));
    const selected = action.keys.map(key => pending.choices.get(key)!);
    if (!selected.every(item => current.has(JSON.stringify(item)))) return 0;
    return this.memory.importChat(selected) ? selected.length : 0;
  }
}
