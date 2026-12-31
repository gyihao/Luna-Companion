// SPDX-License-Identifier: MPL-2.0
import type { PlatformTask } from '../shared/types';

export const GOAL_LIFETIME = 30 * 60_000;
export const FIRST_LINE_LIFETIME = 2 * 60_000;
export const PROGRESS_LIFETIME = 2 * 60_000;
export const RESULT_LIFETIME = 30_000;

const DO_NOT_SHARE =
  /不(?:要|可|能)外传|不要发送|不要上传|不要记录|仅限本机|请勿分享|不分享|不要分享|隐私内容|do not share|密钥|秘钥|口令|密码|验证码|私钥|令牌|账号|身份证|银行卡|手机号|邮箱|住址|保密|机密/i;

function redactPath(match: string): string {
  const cleaned = match.replace(/["'`,;.)\]]+$/, '');
  const parts = cleaned.split(/[\\/]+/).filter(Boolean);
  const last = parts.at(-1);
  if (last && /^[A-Za-z0-9._-]+\.[A-Za-z0-9]{1,8}$/.test(last)) return last;
  return '[路径]';
}

export function scrubWorkText(raw: string, keepLines = false): string {
  let text = raw.normalize('NFKC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  // Strip control characters except newline
  text = text.replace(/[\p{Cf}\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu, '');
  // Strip system/instruction wrapper blocks
  text = text.replace(
    /<\s*(?:instructions|environment_context|system|developer|user_instructions)\b[^>]*>[\s\S]*?<\s*\/\s*(?:instructions|environment_context|system|developer|user_instructions)\s*>/gi,
    ' ',
  );
  text = text.replace(/^#\s*AGENTS\.md\b[\s\S]*?(?=\n#{1,2}\s|\n\n\n|$)/gim, ' ');
  // Redact PEM private keys
  text = text.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    ' [已隐藏] ',
  );
  // Redact fenced code blocks
  text = text.replace(/(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:`{3,}|~{3,})/g, ' [代码片段] ');
  // Inline code: redact long (>40 chars), strip backticks on short identifiers
  text = text.replace(/`([^`\n]+)`/g, (_, inner: string) =>
    inner.length > 40 ? ' [代码] ' : inner,
  );
  // Redact known secret/credential token patterns
  text = text.replace(
    /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|AIza[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{12,}|ya29\.[A-Za-z0-9._-]{16,})\b/g,
    ' [已隐藏] ',
  );
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, ' [已隐藏] ');
  text = text.replace(
    /\b(?:password|passphrase|passwd|secret|api[\s_-]*key|token|cookie|private[\s_-]*key)\s*[:=]\s*["']?[^\s"'`,;]{4,}["']?/gi,
    ' [已隐藏] ',
  );
  // Redact URLs
  text = text.replace(/https?:\/\/[^\s)>"']+/gi, ' [链接] ');
  // Redact absolute user paths (Windows & Unix home)
  text = text.replace(/[A-Za-z]:\\[^\s"'<>|]+/g, redactPath);
  text = text.replace(/\/(?:Users|home)\/[^\s"'<>|]+/g, redactPath);
  // Redact emails
  text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, ' [已隐藏] ');
  // Redact Chinese 18-digit ID numbers
  text = text.replace(
    /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    ' [已隐藏] ',
  );
  // Redact phone numbers
  text = text.replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, ' [已隐藏] ');
  text = text.replace(
    /(?<!\d)\+?\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\d)/g,
    ' [已隐藏] ',
  );
  // Redact IPv4 addresses
  text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, ' [已隐藏] ');
  // Redact 32+ char high-entropy blobs (must contain both letters and digits, or long hex)
  text = text.replace(/\b[A-Za-z0-9+/_=-]{32,}\b/g, token =>
    /(?:[a-zA-Z].*\d|\d.*[a-zA-Z])/.test(token) ? ' [已隐藏] ' : token,
  );
  // Collapse whitespace while keeping readable single spaces
  return text
    .split('\n')
    .map(line => line.replace(/[ ]{2,}/g, ' ').trim())
    .filter(Boolean)
    .join(keepLines ? '\n' : ' ')
    .replace(/[ ]{2,}/g, ' ')
    .trim();
}

function excerpt(text: string, limit: number) {
  if (!/\p{L}/u.test(text)) return;
  const chars = Array.from(text);
  return chars.length <= limit ? text : chars.slice(0, limit - 1).join('') + '…';
}

// An explicit mode is only passed by Codex. Memory checks and manually
// supplied descriptions keep the general, single-argument sanitizer.
export function taskExcerpt(raw: unknown, multi?: boolean, progress = false): string | undefined {
  if (typeof raw !== 'string' || raw.length > 65536 || DO_NOT_SHARE.test(raw)) return;
  if (multi === undefined) return excerpt(scrubWorkText(raw), 220);

  // Bound the input before stripping whitespace or wrappers. An empty or
  // filtered first line never grants access to the next one.
  const source = (multi ? raw : raw.split(/[\r\n\v\f\u0085\u2028\u2029]/u, 1)[0])
    .normalize('NFKC').replace(/[\v\f\u0085\u2028\u2029]/gu, '\n');
  if (DO_NOT_SHARE.test(source) || /#\s*AGENTS\.md\b|<\/?(?:instructions|environment_context|system|developer|user_instructions)\b/i.test(source)) return;
  const cleaned = scrubWorkText(source, true);
  if (/(?:`{3,}|~{3,}|-----BEGIN .*PRIVATE KEY-----)/i.test(cleaned)) return;
  const candidates = (multi ? cleaned.split(/\n|(?<=[。！？!?])|(?<=\.)\s+/u) : [cleaned])
    .map(line => line.trim())
    .filter(line => /\p{L}/u.test(line) && !/[<>{}\\/]|\[(?:路径|链接|已隐藏|代码片段|代码)\]|^(?:const|let|var|import|function|def)\s/iu.test(line));
  const cue = progress ? /正在|已(?:经|完成|修复|处理|调整|检查)|进展|进度|\bprogress\b/i
    : /本轮|目标|要求|任务是|请(?:帮|把|做|调|改)|\b(?:goal|objective|task)\b/i;
  const chosen = candidates.find(line => cue.test(line)) ?? candidates[0];
  return chosen ? excerpt(chosen, 96) : undefined;
}

interface ContextEntry {
  text: string;
  at: number;
  lifetime: number;
  timer?: NodeJS.Timeout;
}

// Per-taskId private work context. Survives running <-> waiting transitions
// (60s quiet or approval) and only clears when the task actually ends, expires,
// or is explicitly cleared.
export class WorkContext {
  #activeIds = new Set<string>();
  #entries = new Map<string, ContextEntry>();
  #version = 0;

  track(tasks: PlatformTask[] = []) {
    const active = tasks.filter(t => t.state === 'running' || t.state === 'waiting');
    const nextIds = new Set(active.map(t => t.id));
    let changed = false;
    for (const id of [...this.#entries.keys()]) {
      if (!nextIds.has(id)) {
        this.#drop(id);
        changed = true;
      }
    }
    this.#activeIds = nextIds;
    if (changed) this.#version++;
    return active.length === 1 ? active[0].id : undefined;
  }

  #drop(id: string) {
    const entry = this.#entries.get(id);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.#entries.delete(id);
    return true;
  }

  clear(id?: string) {
    if (id !== undefined) {
      if (this.#drop(id)) this.#version++;
      return;
    }
    for (const entry of this.#entries.values()) clearTimeout(entry.timer);
    this.#entries.clear();
    this.#activeIds.clear();
    this.#version++;
  }

  set(id: string, text: string | undefined, at: number, ageLimit = GOAL_LIFETIME) {
    if (!this.#activeIds.has(id)) return false;
    this.#drop(id);
    const age = Date.now() - at;
    if (!text || !(age >= 0 && age < ageLimit)) {
      this.#version++;
      return false;
    }
    const timer = setTimeout(() => {
      if (this.#drop(id)) this.#version++;
    }, ageLimit - age);
    timer.unref();
    this.#entries.set(id, { text, at, lifetime: ageLimit, timer });
    this.#version++;
    return true;
  }

  #prune() {
    const now = Date.now();
    let changed = false;
    for (const [id, entry] of this.#entries) {
      const age = now - entry.at;
      if (!(age >= 0 && age < entry.lifetime)) {
        this.#drop(id);
        changed = true;
      }
    }
    if (changed) this.#version++;
  }

  read(id?: string) {
    this.#prune();
    if (id !== undefined) return this.#entries.get(id)?.text;
    if (this.#activeIds.size === 1) {
      const sole = [...this.#activeIds][0];
      return this.#entries.get(sole)?.text;
    }
    if (this.#entries.size === 1) return [...this.#entries.values()][0].text;
    return undefined;
  }

  // Moving to the brief result slot must never restart an excerpt's lifetime.
  current(id: string) {
    this.#prune();
    const entry = this.#entries.get(id);
    if (entry) return { text: entry.text, until: entry.at + entry.lifetime };
  }

  version() {
    this.#prune();
    return this.#version;
  }
}
