// SPDX-License-Identifier: MPL-2.0
import { formatLunaText } from '../../shared/persona';
import type { MoodId, PersonaTone } from '../../shared/types';

export interface ScriptLine {
  mood: MoodId;
  text: string;
}

// Short enough for one line over the book. Never use task text here.
export const READING_LINES = [
  '这一页，倒值得细看。',
  '稍等，容我把思路理清。',
  '嘘，正想到要紧处呢。',
  '你且喝口茶，容我想想。',
  '这一处，得再斟酌斟酌。',
  '别催，仔细些总没坏处。',
] as const;

export type InteractionKind =
  | 'welcome'
  | 'returned'
  | 'headpat'
  | 'cheekPoke'
  | 'bodyTap'
  | 'rapidPoke'
  | 'dragLift'
  | 'dragDrop'
  | 'edgePeek'
  | 'idleChatter';

const SCRIPTS: Record<InteractionKind, ScriptLine[]> = {
  returned: [
    { mood: 'idle', text: '欢迎回来，{user}。坐一会儿再忙吧。' },
    { mood: 'idle', text: '回来了呀，{user}。我正好读完这一页。' },
    { mood: 'idle', text: '嗯，{user}。你回来了，我也精神些了。' },
  ],
  welcome: [
    {
      mood: 'smug',
      text: '久等了，{user}。今天也由樱小路露娜来陪着你——有什么想聊的或要帮忙的，随时唤我就是。',
    },
    {
      mood: 'idle',
      text: '桌面收拾得还算顺眼嘛，{user}。别太紧绷着，我在旁边陪你一起慢慢做就好。',
    },
  ],
  headpat: [
    {
      mood: 'blush',
      text: '等、等等呀，{user}……随随便便摸女孩子的头发可是很失礼的……好吧，只准轻轻地摸一会儿哦。',
    },
    {
      mood: 'blush',
      text: '唔……手法倒是挺温柔的呢。别露出那种得意的表情啦，{user}，我的辫子要是弄乱了可要你负责。',
    },
    {
      mood: 'smug',
      text: '呵呵，就这么想亲近我吗，{user}？念在你平时还算努力的份上，今天特许你多夸我两句。',
    },
    {
      mood: 'idle',
      text: '……嗯，其实被你这样摸摸头，感觉也并不坏呢。累了的话随时来找我充会儿电吧，{user}。',
    },
  ],
  cheekPoke: [
    {
      mood: 'surprised',
      text: '呀……！突然戳我脸颊做什么呀，{user}！我可不是什么软绵绵的布偶哦。',
    },
    {
      mood: 'blush',
      text: '真是的，都这么大人了还喜欢搞这种小恶作剧……不过既然你这么闲，不如陪我聊两句？',
    },
    {
      mood: 'annoyed',
      text: '喂，{user}，再戳下去的话，今天的红茶点心可就没有你的份了哦。',
    },
  ],
  bodyTap: [
    {
      mood: 'idle',
      text: '嗯？找我有事吗，{user}？双击我或者按快捷键，就能打开对话窗细说哦。',
    },
    {
      mood: 'smug',
      text: '我在好好看着你呢，{user}。可别趁我没注意的时候偷偷分心发呆呀。',
    },
    {
      mood: 'thinking',
      text: '手头的事情进展得顺利吗？要是卡壳了，把屏幕截给我看也行，咱们一起理一理。',
    },
  ],
  rapidPoke: [
    {
      mood: 'annoyed',
      text: '喂！{user}！连着戳这么多次是想挑战我的耐心极限吗？给我把手收回去反省一下！',
    },
    {
      mood: 'annoyed',
      text: '真是拿你没辙……再闹的话，大小姐今天可真的要生闷气不理你三分钟了哦！',
    },
    {
      mood: 'blush',
      text: '够、够了啦！再怎么想引起我注意，也用不着一直戳我吧，{user}……真是笨蛋。',
    },
  ],
  dragLift: [
    {
      mood: 'surprised',
      text: '哇……！{user}，拎人之前好歹先打声招呼呀！',
    },
    {
      mood: 'surprised',
      text: '等一下、动作轻点啦！裙摆都要飘起来了！',
    },
  ],
  dragDrop: [
    {
      mood: 'blush',
      text: '呼……这个位置视野倒是不错，{user}还算有眼光。',
    },
    {
      mood: 'idle',
      text: '好啦，就在这里安顿下来吧。要是挡到你干活了，再轻轻把我挪到边上就行。',
    },
  ],
  edgePeek: [
    {
      mood: 'smug',
      text: '躲在屏幕边缘偷偷观察你，这种感觉意外地有趣呢，{user}。',
    },
    {
      mood: 'idle',
      text: '我就先靠在边上陪你啦，不打扰你专心忙正事，需要时随时叫我出来。',
    },
  ],
  idleChatter: [
    {
      mood: 'idle',
      text: '坐了这么久，记得喝口温水润润喉哦，{user}。',
    },
    {
      mood: 'smug',
      text: '专心做事时候的{user}，看起来倒还挺靠谱的嘛。继续保持哦。',
    },
    {
      mood: 'thinking',
      text: '唔……一会儿要不要泡一壶带佛手柑香气的伯爵红茶呢。{user}想喝点什么？',
    },
    {
      mood: 'blush',
      text: '咳、我只是顺路看你一眼而已，才不是因为太安静了觉得有点寂寞呢，{user}。',
    },
    {
      mood: 'idle',
      text: '如果有什么拿不定主意的小事，也可以直接跟我商量，两个人的视角总比一个人清晰。',
    },
  ],
};

const TONE_EXTRA_CHATTER: Partial<Record<PersonaTone, ScriptLine[]>> = {
  'classic-tsundere': [
    {
      mood: 'annoyed',
      text: '喂，{user}，背稍微挺直一点啦。弯着腰盯屏幕，明天肩膀酸了可别向我抱怨。',
    },
    {
      mood: 'smug',
      text: '能有我樱小路露娜在桌面上督促你，{user}可要好好珍惜这份荣幸呀。',
    },
  ],
  'gentle-companion': [
    {
      mood: 'blush',
      text: '不用事事都逼自己做到满分哦，{user}。慢慢来，我会一直陪在你身边的。',
    },
    {
      mood: 'idle',
      text: '窗外的光线真舒服呢，{user}累了就抬头远眺一会儿，让眼睛歇一歇吧。',
    },
  ],
};

let lastLineText = '';

export function pickLunaScript(
  kind: InteractionKind,
  userTitle: string,
  tone: PersonaTone = 'balanced-warm',
): ScriptLine {
  const base = SCRIPTS[kind];
  const extra = kind === 'idleChatter' ? (TONE_EXTRA_CHATTER[tone] ?? []) : [];
  const pool = [...base, ...extra];

  const candidates = pool.length > 1 ? pool.filter((item) => item.text !== lastLineText) : pool;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
  lastLineText = chosen.text;

  return {
    mood: chosen.mood,
    text: formatLunaText(chosen.text, userTitle),
  };
}
