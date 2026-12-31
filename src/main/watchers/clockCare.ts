// SPDX-License-Identifier: MPL-2.0
import { formatLunaText, lunaLine, type LunaVoice } from '../../shared/persona';
import type { FocusSnapshot } from '../../shared/focus-timer';
import { inTimeWindow, nightBucketDay, parseTimeMinutes } from '../../shared/time-window';
import type { LunaSettings, MoodId, PersonaTone, QuietSnapshot } from '../../shared/types';
import type { LunaWatcher, WatcherBus } from './bus';

type TimeSlot = 'morning' | 'noon' | 'afternoon' | 'evening' | 'late-night';
type PersonaTag = PersonaTone | 'shared';
type TaggedLine = { text: string; tones: readonly PersonaTag[] };

function tagSlotLines(lines: readonly string[]): TaggedLine[] {
  return lines.map((text, idx) => {
    if (idx === 0) return { text, tones: ['balanced-warm'] };
    if (idx === 1) return { text, tones: ['classic-tsundere'] };
    if (idx === 2) return { text, tones: ['gentle-companion'] };
    if (idx === 6 || idx === 7) return { text, tones: ['classic-tsundere', 'balanced-warm'] };
    if (idx === 8 || idx === 9) return { text, tones: ['gentle-companion', 'balanced-warm'] };
    return { text, tones: ['shared'] };
  });
}

export function pickClockCareLine(
  slotId: string,
  lines: readonly string[],
  persona: LunaVoice,
  recentBySlot: Map<string, string[]>,
  random: () => number = Math.random,
): string {
  const tone: PersonaTone = persona.tone ?? 'balanced-warm';
  const tagged = tagSlotLines(lines);
  const eligible = tagged.filter(item => item.tones.includes('shared') || item.tones.includes(tone));
  const pool = eligible.length > 0 ? eligible : tagged;
  const recent = recentBySlot.get(slotId) ?? [];
  const skip = recent.slice(-Math.min(pool.length - 1, 4));
  const fresh = pool.filter(item => !skip.includes(item.text));
  const chosen = (fresh.length > 0 ? fresh : pool)[Math.floor(random() * (fresh.length > 0 ? fresh.length : pool.length))] ?? pool[0];
  recentBySlot.set(slotId, [...recent.slice(-5), chosen.text]);
  return formatLunaText(chosen.text, persona.userTitle);
}

function getTimeSlot(now: Date, startMin: number, endMin: number): TimeSlot {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (inTimeWindow(nowMin, startMin, endMin)) return 'late-night';
  const hour = now.getHours();
  if (hour < 11) return 'morning';
  if (hour < 14) return 'noon';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

const SLOT_MESSAGES: Record<TimeSlot, { title: string; mood: MoodId; lines: string[] }> = {
  morning: {
    title: '晨间问候',
    mood: 'smug',
    lines: [
      '早安。今天的第一杯茶，{user}肯陪我喝吗？',
      '早安。怎么，见了我还没醒神？那就去泡壶浓茶吧。',
      '早安。不急，等茶香散开了再开始吧。',
      '早安，{user}。昨晚睡得可好？精神不错的话，今天就从容些。',
      '早安。晨光正好，把窗帘拉开些，人也会清爽许多。',
      '早安。今天要做的事我已经记在心里了，你先安心吃顿早饭。',
      '早安。可别空着肚子就坐到桌前，我会盯着你的。',
      '早安。新的一天，先理一理头绪，再慢慢动手也不迟。',
      '早安，{user}。今天的红茶我挑了清淡些的，正合早晨。',
      '早安。既然醒了，就先伸个懒腰，把困意留在被窝里吧。',
    ],
  },
  noon: {
    title: '午间关怀',
    mood: 'idle',
    lines: [
      '到午饭时间了。今天想吃什么？我可不接受「随便」。',
      '午餐可不能拿饼干敷衍。去吧，准你多挑一份甜点。',
      '到中午了。慢慢吃顿午饭吧，我在这里等你。',
      '午间到了，{user}。先把屏幕放一放，好好吃顿热乎饭。',
      '忙了一上午，胃该抗议了。去吃午饭，别让我催第二遍。',
      '正午时分最容易犯困。吃过饭若是累了，小憩一刻钟也好。',
      '中午了呢。今天想吃清淡点，还是犒劳自己一顿丰盛的？',
      '手里的事一时半会儿跑不掉，午饭可不能错过。去吧。',
      '到饭点了，{user}。顺便站起来活动活动，别一直坐着。',
      '午餐时间。吃饱了下午才有精神，我可不想看你强撑着。',
    ],
  },
  afternoon: {
    title: '下午茶时刻',
    mood: 'smug',
    lines: [
      '下午茶的时间到了。那块最漂亮的点心，留给你好了。',
      '再忙也得给我的下午茶留点时间吧？只借你一刻钟。',
      '午后最适合偷一会儿闲了。{user}要陪我喝杯红茶吗？',
      '下午容易走神，正好停下来喝口热茶，醒一醒脑子。',
      '茶已经温好了，{user}。要不要配一点司康或小饼干？',
      '午后的光线斜斜照进来，正适合歇一歇眼睛，聊上两句。',
      '别总绷着弦。下午茶的规矩，就是允许自己偷懒片刻。',
      '这会儿最适合给自己倒杯水，顺便松一松发紧的肩膀。',
      '下午茶时间到。若是觉得乏了，就靠在椅背上发会儿呆吧。',
      '茶香都飘过来了，{user}还不肯抬头看我一眼吗？',
    ],
  },
  evening: {
    title: '傍晚陪伴',
    mood: 'idle',
    lines: [
      '天色不早了。{user}也该给自己留点时间了。',
      '都到晚上了。明天的事，劳驾你留给明天的自己。',
      '傍晚了呢。手里的事慢慢收尾，晚饭也要好好吃。',
      '暮色沉下来了，{user}。今天也辛苦了，接下来放轻松些吧。',
      '晚饭想好怎么解决了吗？别又拖到很晚才随便垫两口。',
      '天黑了，记得把室内的灯开亮些，别只盯着屏幕。',
      '傍晚是最适合收心的时候。把今天做完的事划掉，就够了。',
      '夜色渐浓，{user}。晚上打算听点音乐，还是早点歇息？',
      '忙碌了一整天，该换个节奏了。今晚我陪你慢慢度过。',
      '夕阳都落下了，剩下的工作就留个记号，别再硬赶了。',
    ],
  },
  'late-night': {
    title: '深夜催睡',
    mood: 'sleepy',
    lines: [
      '这么晚了呀。手里的事先放一放，去睡吧。',
      '熬夜可换不来我的夸奖。听话，收工睡觉。',
      '夜深了。剩下的明天再说，好吗？晚安。',
      '已经很晚了，{user}。眼睛和精神都需要休息，别再硬撑了。',
      '夜色这么深，连茶都凉了。把电脑合上，去洗漱吧。',
      '再熬下去，明天醒来又要头疼了。听我的，今晚就到这里。',
      '深夜的效率往往不如明早的一刻钟。{user}，先去睡吧。',
      '我在这里守着，明天的事跑不掉。你先去安心睡一觉。',
      '已经过了该休息的钟点啦。乖乖躺下，晚安，{user}。',
      '灯光再亮也挡不住困意。收个尾，道声晚安就去睡吧。',
    ],
  },
};

const LATE_NIGHT_NUDGE_LINES: string[] = [
  '还不肯睡？真拿你没办法。今晚就听我一回吧。',
  '还没睡？难道{user}要等我亲自来关灯吗？',
  '我也有些困了呢。道声晚安，我们都去睡吧。',
  '又过去好一会儿了，{user}。再不睡，明天可要没精神了。',
  '还在熬着呀？把最后一点收尾存好，这就去休息吧。',
  '屏幕的光在深夜里最伤眼睛了。听话，先去睡一觉。',
  '连夜风都静下来了，{user}怎么还不肯去躺着？',
  '别再说「马上就好」了，我刚才可听见了。快去睡吧。',
  '再陪你坐一会儿可以，但之后必须乖乖关灯睡觉，好吗？',
  '夜已经深透了，{user}。剩下的交给我记着，你先去休息。',
];

export class ClockCareWatcher implements LunaWatcher {
  readonly id = 'clock-care';
  private startupTimer: NodeJS.Timeout | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastGreetSlotKey = '';
  private lastBreakAt = Date.now();
  private lastLateNightNudgeAt = 0;
  private quiet = false;
  private systemQuiet = false;
  private timingRound = false;
  private recentBySlot = new Map<string, string[]>();

  constructor(
    private readonly bus: WatcherBus,
    private readonly getSettings: () => LunaSettings,
    private readonly scheduleNear?: () => boolean,
    private readonly generateLateNight?: (info: { repeated: boolean; timeText: string }) => Promise<string | null>,
  ) {}

  start(): void {
    this.stop();
    this.markCurrentTime(true);
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      this.checkNow(true);
    }, 4500);
    this.timer = setInterval(() => this.checkNow(false), 60_000);
  }

  setQuiet({ manual, locked, suspended, foreground, away }: QuietSnapshot): void {
    const systemQuiet = locked || suspended || !!away;
    const quiet = manual || systemQuiet || !!foreground;
    // Time away, lock or sleep breaks continuous use, even if manual quiet stays on.
    // Manual quiet alone consumes missed reminders without delaying future ones.
    if (this.systemQuiet && !systemQuiet) this.markCurrentTime(true);
    else if (this.quiet && !quiet) this.markCurrentTime(false);
    this.systemQuiet = systemQuiet;
    this.quiet = quiet;
  }

  setFocus({ enabled, phase, paused }: FocusSnapshot): void {
    const running = enabled && !paused && (phase === 'focus' || phase === 'rest');
    if (this.timingRound && !running) {
      // Consume missed slots before releasing the regular reminders, whichever
      // of the two timers fires first. Cancelling is not a completed break.
      this.markCurrentTime(phase === 'ready' || phase === 'finished');
    }
    this.timingRound = running;
  }

  private timing({
    lateNightHour,
    lateNightStart,
    lateNightEnd,
    lateNightIntervalMinutes,
    breakReminderMinutes,
  }: LunaSettings['watchers']) {
    const now = new Date();
    const at = now.getTime();
    const startMin = parseTimeMinutes(lateNightStart ?? lateNightHour, 23 * 60);
    const endMin = parseTimeMinutes(lateNightEnd, 5 * 60);
    const slot = getTimeSlot(now, startMin, endMin);
    const bucket = slot === 'late-night'
      ? nightBucketDay(now, startMin, endMin)
      : `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    const slotKey = `${bucket}:${slot}`;
    const intervalMin = lateNightIntervalMinutes === undefined ? 45 : lateNightIntervalMinutes;
    return {
      at, now, slot, slotKey,
      nightDue: slot === 'late-night' && intervalMin > 0 && at - this.lastLateNightNudgeAt >= intervalMin * 60_000,
      breakDue: breakReminderMinutes > 0 && at - this.lastBreakAt >= breakReminderMinutes * 60_000,
    };
  }

  private markCurrentTime(restart: boolean): void {
    const { at, slotKey, nightDue, breakDue } = this.timing(this.getSettings().watchers);
    if (restart || breakDue) this.lastBreakAt = at;
    if (restart || nightDue || slotKey !== this.lastGreetSlotKey) this.lastLateNightNudgeAt = at;
    this.lastGreetSlotKey = slotKey;
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private publishLateNight(at: number, now: Date, repeated: boolean, title: string, fallback: string): void {
    const round = this.timer;
    const emit = (bubbleText: string) => {
      if (!round || round !== this.timer || this.quiet || this.timingRound ||
          !this.getSettings().watchers.clockCareEnabled || this.scheduleNear?.()) return;
      this.bus.publish({
        source: 'clock-care',
        status: 'notice',
        title,
        moodHint: 'sleepy',
        bubbleText,
        priority: 'high',
        timestamp: at,
      });
    };
    if (!this.generateLateNight) {
      emit(fallback);
      return;
    }
    const timeText = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    void this.generateLateNight({ repeated, timeText })
      .then(text => emit(text?.trim() || fallback), () => emit(fallback));
  }

  private checkNow(isStartup: boolean): void {
    if (this.quiet || this.timingRound) return;
    if (this.scheduleNear?.()) return this.markCurrentTime(false);
    const settings = this.getSettings();
    if (!settings.watchers.clockCareEnabled) return;

    const { at, now, slot, slotKey, nightDue, breakDue } = this.timing(settings.watchers);

    if (slotKey !== this.lastGreetSlotKey) {
      this.lastGreetSlotKey = slotKey;
      const spec = SLOT_MESSAGES[slot];
      const fallback = pickClockCareLine(slot, spec.lines, settings.persona, this.recentBySlot);
      if (slot === 'late-night') {
        this.lastLateNightNudgeAt = at;
        this.publishLateNight(at, now, false, spec.title, fallback);
        return;
      }
      this.bus.publish({
        source: 'clock-care',
        status: 'notice',
        title: spec.title,
        moodHint: spec.mood,
        bubbleText: fallback,
        priority: 'normal',
        timestamp: at,
      });
      return;
    }

    if (isStartup) return;

    // Periodic late-night nudge if still awake
    if (nightDue) {
      this.lastLateNightNudgeAt = at;
      this.publishLateNight(
        at,
        now,
        true,
        '深夜提醒',
        pickClockCareLine('late-night-nudge', LATE_NIGHT_NUDGE_LINES, settings.persona, this.recentBySlot),
      );
      return;
    }

    // Gentle break reminder
    if (breakDue) {
      this.lastBreakAt = at;
      this.bus.publish({
        source: 'clock-care',
        status: 'notice',
        title: '小憩提醒',
        moodHint: 'blush',
        bubbleText: lunaLine(settings.persona,
          '坐了好一会儿了。起来松松肩，陪我望望窗外吧。',
          '{user}打算和椅子缝在一起吗？起来走两步。',
          '先歇一会儿吧。伸个懒腰，看看远处，我陪着你。',
        ),
        priority: 'low',
        timestamp: at,
      });
    }
  }
}
