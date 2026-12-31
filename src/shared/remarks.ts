// SPDX-License-Identifier: MPL-2.0
import { defaultStorage, normalizeStorage, type StoragePreferences } from './remark-storage';
import { normalizeRoutes, type Routes } from './remark-routing';
export const remarkKinds = {
  idle: '闲聊', companion: '陪伴', invite: '邀约', entertainment: '娱乐',
  touch: '互动', work: '手账', motion: '日常',
} as const;
export type RemarkKind = keyof typeof remarkKinds;
export type BubbleKind = RemarkKind | 'welcome' | 'reply' | 'normal' | 'return' | 'focus';
export type RemarkScene = 'idle' | 'companion' | 'music' | 'video' | 'game' | 'work';
export interface RemarkInput { kind: RemarkKind; text: string; online?: boolean; sensitive?: boolean; scene?: RemarkScene }
export interface Remark extends RemarkInput { time: number }
export type WorkTrigger = 'prompt' | 'step' | 'result';
function triggers(value: unknown): WorkTrigger[] {
  return Array.isArray(value) ? (['prompt', 'step', 'result'] as const).filter(k => value.includes(k)) : [];
}
export interface RemarkPreferences extends StoragePreferences {
  routes?: Routes;
  readCodexGoals?: boolean;
  shareCodexContext?: boolean;
  online: boolean;
  mode: 'local' | 'mixed' | 'ai';
  length: 'short' | 'medium' | 'expansive';
  minSeconds: number;
  maxSeconds: number;
  hourly: number;
  aiHourly?: number;
  chance: number;
  duration: number;
  follow: number;
  work: boolean;
  scenes: boolean;
  codexEvents: WorkTrigger[];
  antigravityEvents: WorkTrigger[];
  readCodexSteps: boolean;
  shareCodexSteps: boolean;
  readCodex: boolean;
  readAntigravity: boolean;
  shareWork: boolean;
  shareMedia: boolean;
  shareGame: boolean;
}
export const defaultRemarks: RemarkPreferences = {
  routes: {}, readCodexGoals: false, shareCodexContext: false,
  ...defaultStorage, online: false, mode: 'mixed', length: 'expansive', minSeconds: 30, maxSeconds: 90, hourly: 12, aiHourly: -1,
  chance: 80, duration: 10, follow: 30, work: false, scenes: true,
  codexEvents: [], antigravityEvents: [], readCodexSteps: false, shareCodexSteps: false,
  readCodex: false, readAntigravity: false, shareWork: false, shareMedia: false, shareGame: false,
};

export function normalizeRemarks(value?: Partial<RemarkPreferences> & { minutes?: number }): RemarkPreferences {
  if (!value) return { ...defaultRemarks };
  function integer(n: unknown, low: number, high: number, fallback: number) {
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= low && n <= high ? n : fallback;
  }
  const old = integer(value.minutes, 1, 1440, 0) * 60;
  const minSeconds = integer(value.minSeconds, 5, 86400, old || defaultRemarks.minSeconds);
  const maxSeconds = integer(value.maxSeconds, 5, 86400, old || defaultRemarks.maxSeconds);
  const online = value.online === true;
  const work = value.work === true;
  const readCodex = value.readCodex === true;
  const readAntigravity = value.readAntigravity === true;
  return {
    ...normalizeStorage(value), online, work, readCodex, readAntigravity,
    routes: normalizeRoutes(value.routes),
    readCodexGoals: (readCodex || value.readCodexSteps === true) && value.readCodexGoals === true,
    shareCodexContext: work && value.shareCodexContext === true &&
      ((readCodex && value.shareWork === true) || (value.readCodexSteps === true && value.shareCodexSteps === true)),
    codexEvents: triggers(value.codexEvents), antigravityEvents: triggers(value.antigravityEvents),
    readCodexSteps: value.readCodexSteps === true,
    shareCodexSteps: work && value.readCodexSteps === true && value.shareCodexSteps === true,
    mode: value.mode === 'local' || value.mode === 'ai' ? value.mode : 'mixed',
    length: value.length === 'short' || value.length === 'medium' || value.length === 'expansive' ? value.length : 'expansive',
    minSeconds: Math.min(minSeconds, maxSeconds), maxSeconds: Math.max(minSeconds, maxSeconds),
    aiHourly: integer(value.aiHourly, 1, 720, -1),
    hourly: value.hourly === -1 ? -1 : integer(value.hourly, 1, 720, defaultRemarks.hourly),
    chance: integer(value.chance, 0, 100, old ? 100 : defaultRemarks.chance),
    duration: integer(value.duration, 2, 60, defaultRemarks.duration),
    follow: integer(value.follow, 0, 100, old ? 0 : defaultRemarks.follow),
    scenes: value.scenes !== false,
    // Pausing AI leaves the user's choices intact. The main process blocks
    // generation while paused and clears grants when the destination changes.
    shareWork: work && (readCodex || readAntigravity) && value.shareWork === true,
    shareMedia: value.shareMedia === true, shareGame: value.shareGame === true,
  };
}

export function isRemarkKind(kind: unknown): kind is RemarkKind {
  return typeof kind === 'string' && Object.hasOwn(remarkKinds, kind);
}

// Named entertainment lines always wrap the title (including games) in 《》.
// Drop the entire line, including any artist before it.
export function privateRemark(input: RemarkInput) {
  return input.kind === 'entertainment' && input.text.includes('《');
}

export function replyDraft(text: string, draft: string) {
  return '露娜刚才说「' + text + '」\n' + draft;
}

export function remarkCaps(length: RemarkPreferences['length'], isWork: boolean) {
  if (length === 'short') return { targetMin: 25, targetMax: 45, cap: isWork ? 70 : 55 };
  if (length === 'medium') return { targetMin: 40, targetMax: 65, cap: isWork ? 90 : 75 };
  return { targetMin: 55, targetMax: 115, cap: isWork ? 180 : 150 };
}

const OPEN_PAIR: Record<string, string> = { '「': '」', '『': '』', '《': '》', '（': '）', '(': ')', '“': '”', '‘': '’' };
const CLOSE_PAIR = new Set(Object.values(OPEN_PAIR));
const TRAILING_INCOMPLETE = /(?:不过|但是|只是|然而|虽然|即使|哪怕|除非|如果|因为|所以|但是|但|却|并非|尚未|还没|没有|不再|不要|别|不|没|而|且|并|与|和|或|的|了|着|过)$/;

export function trimSpeech(text: string, softCap: number, options?: { strictWork?: boolean }): string | null {
  const trimmed = text.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= softCap) return trimmed;

  const stack: string[] = [];
  let inAsciiDouble = false;
  const sentenceCuts: number[] = [];
  const clauseCuts: number[] = [];

  for (let i = 0; i < softCap; i++) {
    const ch = chars[i];
    if (ch === '"') {
      inAsciiDouble = !inAsciiDouble;
      continue;
    }
    if (OPEN_PAIR[ch]) {
      stack.push(OPEN_PAIR[ch]);
      continue;
    }
    if (CLOSE_PAIR.has(ch) && stack.length && stack[stack.length - 1] === ch) {
      stack.pop();
      continue;
    }
    if (stack.length === 0 && !inAsciiDouble) {
      if ('。！？!?\n'.includes(ch)) {
        const end = ch === '\n' ? i : i + 1;
        sentenceCuts.push(end);
      } else if ('；;，,'.includes(ch)) {
        clauseCuts.push(i);
      }
    }
  }

  const minSentence = Math.floor(softCap * 0.42);
  for (let k = sentenceCuts.length - 1; k >= 0; k--) {
    const end = sentenceCuts[k];
    if (end < minSentence) break;
    const candidate = chars.slice(0, end).join('').trim();
    if (candidate && !TRAILING_INCOMPLETE.test(candidate.replace(/[。！？!?]+$/, ''))) {
      return candidate;
    }
  }

  const minClause = Math.floor(softCap * 0.5);
  for (let k = clauseCuts.length - 1; k >= 0; k--) {
    const end = clauseCuts[k];
    if (end < minClause) break;
    const candidate = chars.slice(0, end).join('').trim();
    if (candidate && !TRAILING_INCOMPLETE.test(candidate)) {
      return candidate + '。';
    }
  }

  if (options?.strictWork) return null;

  // Fallback: avoid splitting digits, ASCII identifiers, quotes, or ellipses.
  let cut = softCap - 1;
  while (cut > minSentence) {
    const prev = chars[cut - 1];
    const next = chars[cut];
    if (/[A-Za-z0-9_./-]/.test(prev) && /[A-Za-z0-9_./-]/.test(next)) { cut--; continue; }
    if (prev === '…' || next === '…') { cut--; continue; }
    if (OPEN_PAIR[prev]) { cut--; continue; }
    break;
  }
  const head = chars.slice(0, Math.max(1, cut)).join('').replace(/[，,、；;：:…\s]+$/, '').trim();
  return head ? `${head}…` : chars.slice(0, Math.max(1, softCap - 1)).join('').trim() + '…';
}
