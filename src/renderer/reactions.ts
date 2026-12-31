// SPDX-License-Identifier: MPL-2.0
import type { ChatStreamEvent, MoodId, ProviderKind } from '../shared/types';
import type { ReactionVariant } from '../motion/reactions/variants';

import {
  type ReactionId, validChoice, gestures, clauses, inputCue, statePrefix, needsCare,
  proud, shy, puzzled, concerned, indignant, sleepy, laugh, listen, remind,
} from '../shared/reaction-cues';

type Cue = ReactionId | null;
type Listener = (cue: Cue, mood?: MoodId, variant?: ReactionVariant, source?: 'remark') => void;
type Quiet = (mood: MoodId) => void;

const labels: Partial<Record<MoodId, ReactionId>> = {
  smug: proud, blush: shy, annoyed: indignant, thinking: puzzled, sleepy,
};

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replyCue(reply: string, provider: ProviderKind, mood?: MoodId, userTitle?: string): Cue {
  const opening = clauses(reply.slice(0, 144));
  if (opening.some(s => /^(?:本小姐|我)?(?:可|也|倒|才|还|一点都|并){0,3}(?:不|没有|没)(?:困|睡着|想睡)/.test(s))) return null;
  if (opening.some(s => /^(?:困(?:了|啊|得|$)|想睡|犯困|睡着了|打了个哈欠|睁不开眼)/.test(
    s.replace(/^本小姐/, '').replace(statePrefix, ''),
  ))) return sleepy;
  // Offline labels and templates are shared by unrelated messages (even
  // “早安” is marked smug), so never infer a gesture from those hints.
  if (provider === 'offline') return null;
  const custom = userTitle?.trim();
  const titleHead = new RegExp(`^(?:你|朝日${custom && custom !== '你' && custom !== '朝日' ? '|' + escapeRegex(custom) : ''})`);
  if (opening.some(s => needsCare.test(s.replace(titleHead, '').replace(statePrefix, '')) &&
      titleHead.test(s))) return concerned;
  if (opening.some(s => /别硬撑|别太勉强|不用强撑|别逞强|辛苦你了|你辛苦了|你还好吗|我会担心|我陪着你|休息一会/.test(s))) return concerned;
  if (opening.some(s => /别再(?:捏|戳)|又(?:捏|戳)我|不许(?:捏|戳)|得寸进尺|你这家伙/.test(s))) return indignant;
  if (opening.some(s => /我会害羞|我才没有脸红|别这样夸我|突然说这种话|别这么看着我/.test(s))) return shy;
  if (opening.some(s => /^(?:噗(?:嗤|哧)?|(?:我|本小姐)?(?:都|也|真|又)?(?:被你逗笑了|忍不住笑了))[啊呀呢啦]*$/.test(s))) return laugh;
  if (opening.some(s => /^(?:我(?:在听|听着)|你?(?:接着|继续|慢慢)(?:说|讲))[呢呀啊吧]*$/.test(s))) return listen;
  if (opening.some(s => /^(?:我可要提醒你一句|(?:可别|别|不许)再?熬夜|记得(?:按时|早点)?(?:休息|喝水|睡觉))[哦呀啊了]*$/.test(s))) return remind;
  if (opening.some(s => /这点小事|交给本小姐|难不倒我|尽管夸我|本小姐出马/.test(s))) return proud;
  if (opening.some(s => /你的意思是|你是说|可以再说一遍|没听明白|我也有些疑惑/.test(s))) return puzzled;
  return mood ? labels[mood] ?? null : null;
}

function inferVariant(cue: ReactionId, fullText: string, mood?: MoodId): ReactionVariant | undefined {
  const head = fullText.slice(0, 120);
  if (cue === concerned) {
    if (/加油|你可以|没问题|振作|打起精神|相信你/.test(head)) return 'cheer';
    if (/别硬撑|别太勉强|辛苦|休息|难过|陪着你|没关系|慢慢来/.test(head)) return 'comfort';
    return undefined;
  }
  if (cue === puzzled) {
    if (/原来如此|明白了|想通了|懂了|我知道了/.test(head)) return 'eureka';
    if (/让我想想|容我想想|嗯……/.test(head)) return 'ponder';
    return undefined;
  }
  if (cue === indignant) {
    if (mood === 'smug') return 'smug';
    if (/拿你没办法|真是的|算了/.test(head)) return 'resigned';
    return undefined;
  }
  return undefined;
}

// Nothing is replayed on subscribe. The renderer only gets a number, never
// the transcript, attachments, thread ID, or incremental token stream.
export class DialogueReactions {
  private listener?: Listener;
  private quiet?: Quiet;
  private turn?: { requestId: string; provider: ProviderKind; cue: Cue | undefined; userTitle?: string };
  private readonly last = new Map<ReactionId, number>();
  private lastAt = -Infinity;

  subscribe = (listen: Listener, quiet?: Quiet) => {
    this.listener = listen;
    this.quiet = quiet;
    return () => {
      if (this.listener === listen) this.listener = this.quiet = undefined;
    };
  };

  nudgeSleepy() {
    this.listener?.(sleepy, 'sleepy', undefined, 'remark');
  }

  cancel() {
    this.turn = undefined;
    this.listener?.(null);
  }

  reset() {
    this.cancel();
    this.last.clear();
    this.lastAt = -Infinity;
  }

  // A proactive line has no chat turn, and cannot complete a pending one.
  remark(text: string, provider: ProviderKind, now = performance.now()) {
    if (!this.listener || this.turn || now - this.lastAt < 3600) return;
    const cue = replyCue(text, provider) ?? (/哈哈|呵呵|真有趣/.test(text) ? laugh : null);
    if (cue === null || now - (this.last.get(cue) ?? -Infinity) < 10000) return;
    this.last.set(cue, now);
    this.lastAt = now;
    this.listener(cue, undefined, inferVariant(cue, text), 'remark');
  }

  begin(requestId: string, provider: ProviderKind, text: string, userTitle?: string) {
    this.cancel();
    const cue = inputCue(text);
    // Long inputs and images can have a valid online choice even when
    // they are ineligible for local keyword matching.
    if (cue === undefined && provider === 'offline') return;
    this.turn = { requestId, provider, cue, userTitle };
  }

  complete(evt: ChatStreamEvent, now = performance.now()) {
    const turn = this.turn;
    if (!turn || evt.requestId !== turn.requestId || evt.type !== 'done') return;
    this.turn = undefined;
    if (!this.listener || evt.fallbackUsed || evt.cancelled || evt.error || !evt.fullText?.trim() ||
        (evt.provider && evt.provider !== turn.provider)) return;
    const choice = turn.provider !== 'offline' && validChoice(evt.reaction) ? evt.reaction : undefined;
    if (choice === 'none') {
      this.quiet?.(evt.mood ?? 'idle');
      return;
    }
    if (!choice && turn.cue === undefined) return;
    const cue = choice ? gestures[choice] : turn.cue ?? replyCue(evt.fullText, turn.provider, evt.mood, turn.userTitle);
    if (cue === null) return;
    if (now - this.lastAt < 3600 || now - (this.last.get(cue) ?? -Infinity) < 10000) {
      if (choice) this.quiet?.(evt.mood ?? 'idle');
      return;
    }
    this.last.set(cue, now);
    this.lastAt = now;
    const variant = inferVariant(cue, evt.fullText ?? '', evt.mood);
    this.listener(cue, choice ? evt.mood : undefined, variant);
  }
}
