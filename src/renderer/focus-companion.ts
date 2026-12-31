// SPDX-License-Identifier: MPL-2.0
import { isFocusing, type FocusCue, type FocusGesture, type FocusPhase, type FocusUpdate } from '../shared/focus-timer';
import { lunaLine, type LunaVoice } from '../shared/persona';
import type { ScheduleCue } from '../shared/schedule';

const lines: Record<FocusCue, [FocusPhase, string, string, string]> = {
  start: ['focus', '{user}，时间交给我。可别一会儿就抬头偷看我。', '时间交给我。至于开小差的借口，免了吧。', '{user}，时间交给我。你安心做，我陪着你。'],
  focusEnd: ['ready', '好了，先歇一会儿。连我的茶都快凉了呢。', '先歇一会儿。再说「就差一点」，我可不信了。', '告一段落了呢。先歇一会儿，陪我喝口茶吧。'],
  restEnd: ['finished', '要再来一轮吗，{user}？这次也由我作陪。', '休息够了？要再来一轮，我倒也有空。', '要再来一轮吗，{user}？不急，等你准备好。'],
};

const focusEndVariants: [string, string, string][] = [
  ['好了，先歇一会儿。连我的茶都快凉了呢。', '先歇一会儿。再说「就差一点」，我可不信了。', '告一段落了呢。先歇一会儿，陪我喝口茶吧。'],
  ['这一轮走完了，{user}。先歇一会儿，站起来松松肩吧。', '时间到了，先歇一会儿。把手从键盘上移开，活动一下手腕。', '辛苦了，{user}。这一轮很专注呢，先歇一会儿闭眼喘口气吧。'],
  ['铛铛，专注结束。先歇一会儿，刚好把这杯红茶趁热喝完。', '行了，这一轮算你过关。先歇一会儿再接着来。', '一轮结束了呢。先歇一会儿，喝口温水让眼睛透透气吧。'],
  ['这轮节奏很稳嘛，{user}。先歇一会儿放空五分钟，剩下的待会儿再收拾。', '到此为止，先歇一会儿。勉强拖下去效率反而低。', '刚刚那段时间真安静呀。先歇一会儿吧，慢慢放松就好。'],
];

// Snapshot delivery is unconditional. The performance is a one-shot offer
// to the mounted actor, with speech only on its first visible frame.
export class FocusCompanion {
  private revision = -1;
  private scheduleRevision = -1;
  private focusEndIndex = -1;
  private owner?: { source: 'focus' | 'schedule'; hide: () => void; actor?: (gesture: FocusGesture | null) => void };
  private actor?: (gesture: FocusGesture | null) => void;
  private active = false;
  get focusing() { return this.active; }
  private rest?: 'running' | 'paused';
  get teaRest() { return this.rest; }

  subscribe = (actor: (gesture: FocusGesture | null) => void) => {
    this.actor = actor;
    return () => { if (this.actor === actor) this.actor = undefined; };
  };

  accept({ snapshot, issuedAt, cue }: FocusUpdate, canReact: () => boolean,
    persona: LunaVoice, speak: (line: string) => void, hide: () => void) {
    const { revision, phase, enabled, paused } = snapshot;
    if (!Number.isSafeInteger(revision) || revision <= this.revision) return;
    this.revision = revision;
    this.active = isFocusing(snapshot);
    this.rest = enabled && phase === 'rest' ? (paused ? 'paused' : 'running') : undefined;
    this.cancel('focus');
    if (!enabled || paused || !cue || lines[cue]?.[0] !== phase) return;
    let warm: string, classic: string, gentle: string;
    if (cue === 'focusEnd') {
      this.focusEndIndex = (this.focusEndIndex + 1) % focusEndVariants.length;
      [warm, classic, gentle] = focusEndVariants[this.focusEndIndex];
    } else {
      [, warm, classic, gentle] = lines[cue];
    }
    this.offer(cue, issuedAt, canReact, lunaLine(persona, warm, classic, gentle), speak, hide);
  }

  schedule({ revision, issuedAt }: ScheduleCue, canReact: () => boolean,
    persona: LunaVoice, speak: (line: string) => void, hide: () => void, staticActor = false) {
    if (!Number.isSafeInteger(revision) || revision <= this.scheduleRevision) return;
    this.scheduleRevision = revision;
    this.offer('schedule', issuedAt, canReact, lunaLine(persona,
      '{user}，先前记下的事，到时间了。瞧，我可没忘。', '先前记下的事，到时间了。还好有我替你记着。',
      '{user}，先前记下的事，到时间了。慢慢来，我等你。'), speak, hide, staticActor);
  }

  // A silent phase update from one clock must not withdraw the other's cue.
  cancel(source: 'focus' | 'schedule') {
    const owner = this.owner;
    if (owner?.source !== source) return;
    this.owner = undefined;
    if (owner.actor === this.actor) this.actor?.(null);
    owner.hide();
  }

  private offer(cue: FocusGesture['cue'], issuedAt: number, canReact: () => boolean,
    line: string, speak: (line: string) => void, hide: () => void, staticActor = false) {
    const actor = staticActor ? undefined : this.actor;
    const fresh = () => Number.isFinite(issuedAt) && Date.now() >= issuedAt && Date.now() - issuedAt <= 2000;
    if (!fresh() || !canReact()) return;
    // Static artwork has no gesture callback. A loading dynamic actor still
    // waits for its own next cue and must never replay this one on mount.
    if (!actor) {
      if (staticActor && cue === 'schedule') {
        this.owner = { source: 'schedule', hide };
        speak(line);
      }
      return;
    }
    const owner = this.owner = { source: cue === 'schedule' ? 'schedule' : 'focus', hide, actor };
    let ended = false, shown = false;
    actor({
      cue,
      show: () => {
        if (ended || shown || this.actor !== actor || this.owner !== owner) return;
        shown = true;
        if (fresh() && canReact()) speak(line);
      },
      end: interrupted => {
        if (ended) return;
        ended = true;
        if (interrupted && shown && this.owner === owner) hide();
      },
    });
  }
}
