// SPDX-License-Identifier: MPL-2.0
import { inputCue, type ReactionId } from '../../shared/reaction-cues';
import { formatLunaText } from '../../shared/persona';
import type {
  ChatProvider,
  ChatProviderResult,
  ChatRequest,
  LunaSettings,
  MoodId,
} from '../../shared/types';

interface OfflineRule {
  pattern: RegExp;
  mood: MoodId;
  replies: string[];
}

// Match personal exchanges before the broad topic rules. In
// particular, asking Luna if she is sleepy should not send the user to bed.
const REACTIONS: Record<ReactionId, Omit<OfflineRule, 'pattern'>> = {
  0: { mood: 'smug', replies: [
    '呵，眼光不错嘛，{user}。这句夸奖，我就收下了。',
    '嗯哼。你若是还想再夸一句，我也可以听听。',
  ] },
  1: { mood: 'blush', replies: [
    '……这种话，怎么偏偏挑我看着你的时候说呀。',
    '我听见了，{user}。不必再说一遍了。……也没说不许。',
  ] },
  2: { mood: 'thinking', replies: [
    '嗯？等一等，{user}。你是从哪一步开始觉得不对的？',
    '倒是把我也问住了。把你刚才想到的那一点，再说给我听听。',
  ] },
  3: { mood: 'idle', replies: [
    '……过来，{user}。先在我身边歇一会儿，别的事待会儿再说。',
    '在我这里就不用硬撑了。想说的话，我听着。想安静一会儿也好。',
  ] },
  4: { mood: 'annoyed', replies: [
    '哦呀，{user}。仗着我纵容你，胆子倒是越来越大了。',
    '哼。你是不是觉得，我每次都会这么好说话？',
  ] },
  5: { mood: 'sleepy', replies: [
    '……只是闭了会儿眼。你倒是看得仔细，{user}。',
    '唔……就一小会儿。刚才那句话，容许你再说一遍。',
  ] },
  6: { mood: 'smug', replies: [
    '噗……咳。好吧，{user}，这回算你赢了。',
    '呵呵……你这家伙，偏偏挑我喝茶的时候。',
  ] },
  7: { mood: 'idle', replies: [
    '嗯，我听着呢，{user}。不着急，从你想说的地方讲起吧。',
    '说吧。茶还热着，我有的是时间听你慢慢讲。',
  ] },
  8: { mood: 'annoyed', replies: [
    '那么，{user}，就从现在开始。放下手里的事，喝口水，歇一歇。',
    '我可要提醒你一句，明天的精神也是今天攒下的。该歇一会儿了。',
  ] },
};

const OFFLINE_RULES: OfflineRule[] = [
  {
    pattern: /(早安|早上好|早呀|醒了|起床)/i,
    mood: 'smug',
    replies: [
      '早安，{user}。精神看起来还不错嘛——今天也要有条不紊地把想做的事完成哦，我会在这里看着你的。',
      '早安呀，{user}。红茶的香气最适合清晨了，先伸个懒腰清醒一下，别一上来就盯着屏幕发呆。',
    ],
  },
  {
    pattern: /(晚安|睡了|睡觉|好困|熬夜|太晚)/i,
    mood: 'sleepy',
    replies: [
      '终于肯休息了吗，{user}？真是拿你没办法……好啦，今晚就到这里，快去好好睡一觉，晚安。',
      '眼皮都在打架了还硬撑着，可不像聪明人的做法。去睡吧，{user}，明天醒来我还会在这儿。晚安。',
    ],
  },
  {
    pattern: /(累|好累|疲惫|辛苦|不想干|摆烂|好烦|压力)/i,
    mood: 'blush',
    replies: [
      '……真是的，明明已经很努力了，偶尔承认自己累了又不会怎样。稍微靠在椅背上歇五分钟吧，{user}，这一会儿就准你偷个懒。',
      '眉头都皱成一团了哦，{user}。先去倒杯温水放松一下吧——放心，我不会笑话你的，最多记你一次小差。',
    ],
  },
  {
    pattern: /(可爱|好看|漂亮|喜欢|爱你|贴贴|抱抱|最棒|真好|美)/i,
    mood: 'blush',
    replies: [
      '突、突然说这种话做什么呀，{user}……真是毫无防备的直球。不过……听你这么说，我也不是不开心就是了。',
      '哼，这种夸奖对我来说本来就是理所当然的嘛……才、才没有因为你夸我而得意哦，{user}。',
    ],
  },
  {
    pattern: /(笨|蠢|坏|讨厌|滚|气死|闭嘴|毒舌)/i,
    mood: 'annoyed',
    replies: [
      '哦呀？竟然敢这么对樱小路露娜说话，{user}的胆子倒是见长呢。给我好好反省三秒钟再重新组织语言。',
      '哼，我才不和闹别扭的小孩子一般见识呢。深呼吸两下冷静点，有什么委屈好好说给我听。',
    ],
  },
  {
    pattern: /(bug|报错|代码|写不动|卡住|问题|帮忙|怎么|思路|方案)/i,
    mood: 'thinking',
    replies: [
      '遇到棘手的问题了吗，{user}？先别急着一头扎进去，把报错或卡壳的地方拆成最小的一步慢慢看。如果需要我帮你深度分析，可以在设置里连上云端或本地引擎哦。',
      '嗯……光凭离线台词可没法替你细看代码细节呢。去设置里切换一个 AI 引擎，我就能陪你一起把思路理得明明白白。',
    ],
  },
  {
    pattern: /(吃什么|饿了|红茶|咖啡|下午茶|喝什么|摸鱼)/i,
    mood: 'smug',
    replies: [
      '说到这个，果然还是刚泡好的大吉岭红茶配一块精致甜点最合我心意。{user}也别总饿着肚子干活，去吃点像样的东西吧。',
      '偶尔偷闲喝杯热饮倒也无伤大雅——前提是别一摸鱼就忘了正事哦，{user}。',
    ],
  },
  {
    pattern: /(在吗|你好|嗨|hi|hello|露娜)/i,
    mood: 'idle',
    replies: [
      '我一直都在这里陪着你呀，{user}。有什么想聊的，或者需要我帮你盯着什么，尽管开口就是了。',
      '唤我有什么事吗，{user}？只要不是太无聊的差事，大小姐今天心情不错，可以好好听你说。',
    ],
  },
];

const FALLBACK_REPLIES: Array<{ mood: MoodId; text: string }> = [
  {
    mood: 'idle',
    text: '嗯，我听着呢，{user}。现在是零消耗的本地陪伴模式；如果你想和我展开更深入的自由对话，随时可以在右上角设置里接上 Gemini、Antigravity 或 DeepSeek 哦。',
  },
  {
    mood: 'smug',
    text: '呵呵，{user}特意来找我搭话，我就大发慈悲地陪你聊一会儿吧。要是想让我帮你看截图、出点子，记得在设置里选一个在线引擎呀。',
  },
  {
    mood: 'thinking',
    text: '这句话听起来有点意思呢，{user}。目前我只用着离线剧本回复你；接上 AI 引擎后，我就能把你的每句话都认真接住啦。',
  },
];

const IMAGE_REPLIES: Array<{ mood: MoodId; text: string }> = [
  {
    mood: 'surprised',
    text: '哦呀，特意截了图想给我看吗，{user}？现在是离线陪伴模式，我还没办法细看图片里的文字细节呢——切到 Gemini 或支持看图的引擎后，我就能一眼帮你看完啦。',
  },
];

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export class OfflineLunaProvider implements ChatProvider {
  readonly kind = 'offline' as const;

  constructor(private readonly getSettings: () => LunaSettings) {}

  async sendStream(
    req: ChatRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
    onMood?: (mood: MoodId) => void,
  ): Promise<ChatProviderResult> {
    const userTitle = this.getSettings().persona.userTitle;
    const latest = [...req.messages].reverse().find((m) => m.role === 'user');
    const text = latest?.text ?? '';

    let mood: MoodId = 'idle';
    let chosenTemplate = '';

    if (latest?.imageDataUrl && !text.trim()) {
      const picked = pickRandom(IMAGE_REPLIES);
      mood = picked.mood;
      chosenTemplate = picked.text;
    } else {
      const cue = latest?.imageDataUrl ? null : inputCue(text);
      // Leave technical help and image prompts to the existing providers.
      const matched = cue == null || (cue === 2 && /代码|报错|脚本|程序|bug/i.test(text)) ? OFFLINE_RULES.find((rule) => rule.pattern.test(text)) : REACTIONS[cue];
      if (matched) {
        mood = matched.mood;
        chosenTemplate = pickRandom(matched.replies);
      } else if (latest?.imageDataUrl) {
        const picked = pickRandom(IMAGE_REPLIES);
        mood = picked.mood;
        chosenTemplate = picked.text;
      } else {
        const picked = pickRandom(FALLBACK_REPLIES);
        mood = picked.mood;
        chosenTemplate = picked.text;
      }
    }

    const fullText = formatLunaText(chosenTemplate, userTitle);
    onMood?.(mood);

    // Gentle character-by-character typing rhythm for natural feel
    const chars = Array.from(fullText);
    const step = 3;
    for (let i = 0; i < chars.length; i += step) {
      if (signal?.aborted) {
        throw new Error('已取消回复');
      }
      const chunk = chars.slice(i, i + step).join('');
      onDelta(chunk);
      await new Promise((resolve) => setTimeout(resolve, 18));
    }

    return { fullText, mood };
  }

  async checkHealth(): Promise<{ ok: boolean; detail: string }> {
    return { ok: true, detail: '离线陪伴模式已就绪，无需网络与额度' };
  }
}
