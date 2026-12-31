// SPDX-License-Identifier: MPL-2.0
import { REQUIRED_MOODS, type MoodId } from './types';
import { validChoice, type ReactionChoice } from './reaction-cues';

const VALID_MOOD_SET = new Set<string>(REQUIRED_MOODS);

export function parseMoodId(raw: string | undefined | null): MoodId | undefined {
  const value = raw?.trim().toLowerCase();
  return value && VALID_MOOD_SET.has(value) ? value as MoodId : undefined;
}

// Reserve only an initial sequence of metadata fields. Once the first ordinary
// character arrives, anything resembling a control in Markdown is just text.
const field = /^\[[ \t]*(mood|reaction)[ \t]*:[ \t]*/i;
const maxField = 96;

export class MoodStreamParser {
  private body = false;
  private pending = '';
  private wrapped = false;
  private discarding = false;
  private seen = new Set<string>();
  private detectedMood?: MoodId;
  private choice?: ReactionChoice;
  private visibleText = '';

  push(chunk: string): { delta: string; mood?: MoodId } {
    const previous = this.detectedMood;
    const delta = this.body ? chunk : this.readPrefix(chunk, false);
    this.visibleText += delta;
    return previous !== this.detectedMood ? { delta, mood: this.detectedMood } : { delta };
  }

  private readPrefix(chunk: string, final: boolean) {
    this.pending += chunk;
    while (this.pending) {
      if (this.discarding) {
        const end = this.pending.search(/[\]\r\n]/);
        this.pending = end < 0 ? '' : this.pending.slice(end + 1);
        if (end < 0) return '';
        this.discarding = false;
        continue;
      }
      // Accept a single backtick around each field or the entire header.
      if (this.wrapped && this.pending.startsWith('`')) {
        this.pending = this.pending.slice(1);
        this.wrapped = false;
      }
      this.pending = this.pending.trimStart();
      if (!this.pending) break;
      const tick = this.pending.startsWith('`');
      const text = tick ? this.pending.slice(1) : this.pending;
      if (!text && !final) return '';
      if (!text.startsWith('[')) break;

      const head = text.slice(0, maxField);
      const match = field.exec(head);
      const end = text.search(/[\]\r\n]/);
      if (end === -1 && !final && text.length < maxField) {
        // Avoid stalling a normal Markdown link until its closing bracket.
        const candidate = text.slice(1).trim().toLowerCase();
        if (match || 'mood'.startsWith(candidate) || 'reaction'.startsWith(candidate)) return '';
      }
      if (!match) break;
      // Consume malformed reserved headers too, but do not execute a
      // truncated field. Never retain unbounded non-text data in the parser.
      this.discarding = end < 0 && !final;
      const closed = end >= 0 && end < maxField && text[end] === ']';
      const key = match[1].toLowerCase();
      if (closed && !this.seen.has(key)) {
        const value = text.slice(match[0].length, end).trim().toLowerCase();
        if (key === 'mood') this.detectedMood = parseMoodId(value);
        else if (validChoice(value)) this.choice = value;
      }
      this.seen.add(key);
      this.wrapped ||= tick;
      this.pending = end < 0 ? '' : text.slice(end + 1);
    }
    const rest = this.pending;
    if (!rest && !final) return '';
    this.body = true;
    this.pending = '';
    return rest;
  }

  flush(): { delta: string; fullText: string; mood?: MoodId; reaction?: ReactionChoice } {
    const delta = this.body ? '' : this.readPrefix('', true);
    this.visibleText += delta;
    return { delta, fullText: this.visibleText.trim(), mood: this.detectedMood,
      ...(this.choice ? { reaction: this.choice } : {}) };
  }

  get mood(): MoodId | undefined { return this.detectedMood; }
}

export function stripMoodTags(text: string) {
  const parser = new MoodStreamParser();
  parser.push(text);
  const { fullText, mood } = parser.flush();
  return { text: fullText, mood };
}

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';

export class ThinkStreamFilter {
  private state: 'detect' | 'inside' | 'after-ws' | 'pass' = 'detect';
  private buf = '';

  push(chunk: string): string {
    if (!chunk) return '';
    if (this.state === 'pass') return chunk;

    let out = '';
    let i = 0;
    while (i < chunk.length) {
      if (this.state === 'pass') {
        out += chunk.slice(i);
        break;
      }
      if (this.state === 'detect') {
        this.buf += chunk[i++];
        const trimmed = this.buf.trimStart();
        if (!trimmed) continue;
        const lower = trimmed.toLowerCase();
        if (lower === THINK_OPEN) {
          this.buf = '';
          this.state = 'inside';
        } else if (!THINK_OPEN.startsWith(lower)) {
          out += this.buf;
          this.buf = '';
          this.state = 'pass';
        }
        continue;
      }
      if (this.state === 'inside') {
        const combined = this.buf + chunk.slice(i);
        const idx = combined.toLowerCase().indexOf(THINK_CLOSE);
        if (idx >= 0) {
          const consumed = idx + THINK_CLOSE.length - this.buf.length;
          this.buf = '';
          this.state = 'after-ws';
          i += Math.max(0, consumed);
        } else {
          this.buf = combined.slice(-(THINK_CLOSE.length - 1));
          break;
        }
        continue;
      }
      if (this.state === 'after-ws') {
        const rest = chunk.slice(i);
        const trimmed = rest.trimStart();
        if (!trimmed) break;
        this.state = 'pass';
        out += trimmed;
        break;
      }
    }
    return out;
  }

  flush(): string {
    if (this.state === 'detect') {
      const rest = this.buf;
      this.buf = '';
      this.state = 'pass';
      return rest;
    }
    this.buf = '';
    return '';
  }
}
