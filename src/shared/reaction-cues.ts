// SPDX-License-Identifier: MPL-2.0
// Same order as the approved drawings. A null cue means no gesture.
export const proud = 0, shy = 1, puzzled = 2, concerned = 3, indignant = 4, sleepy = 5;
export const laugh = 6, listen = 7, remind = 8;
export const gestures = { proud, shy, puzzled, concerned, indignant, sleepy, laugh, listen, remind } as const;
export type ReactionId = (typeof gestures)[keyof typeof gestures];
export type ReactionChoice = keyof typeof gestures | 'none';

export function validChoice(value: unknown): value is ReactionChoice {
  return typeof value === 'string' && (value === 'none' || Object.hasOwn(gestures, value));
}

type Cue = ReactionId | null;

// Treat only short spoken clauses as cues. Quoted text, examples and pasted
// code frequently mention feelings that belong to someone else.
export function clauses(text: string) {
  return text.normalize('NFKC')
    .replace(/[“‘「『"'][^”’」』"']*[”’」』"']/g, '□')
    .replace(/\s+/g, '').split(/[,.。!?…;、—~]+/).filter(Boolean);
}

// Strip only familiar beginnings so “我有点困” and “你有点困吗” keep
// distinct owners. Matching “困” anywhere would also catch “困惑” or “困难”.
export const statePrefix = /^(?:我|只是|有点儿?|有些|有一点儿?|有一些|觉得|感觉|好像|真的?|太|很|特别|实在|也|好|已经|又|最近|今天|现在|昨晚|突然|刚才|整个人|工作|上班|这两天){0,7}/;
export const needsCare = /^(?:累(?!计|积|加|赘)|困(?!惑|难|扰|境|住)|想睡|快睡着|睁不开眼|失眠|睡不着|没有?睡|头[疼痛]|不舒服|生病|发烧|撑不住|疲惫|疲倦|沮丧|心烦|好烦|难受|不太?开心|心情不好|难过|想哭|委屈|孤单|孤独|焦虑|害怕|压力(?:好|很|真|太|有点)?大)/;
const sleepyQuestion = /^(?:露娜(?:大小姐)?|大小姐|你)(?:刚才|刚刚|是不是|也|又|在|已经|好像|看起来|有点儿?|很|快){0,5}(?:睡着|犯困|困(?:了|吗|不困|$)|想睡|打瞌睡|打哈欠|没睡醒|睡迷糊)/;
const teaseTouch = /^(?:我|再|想|还|就|要|让我|可以|能不能|来){0,5}[捏戳](?:一?[下戳捏把次]|你|露娜|的|小?脸蛋?|脸颊|嘛|呀|吗|吧)*$/;
const teaseWords = /^(?:露娜|你)(?:真是|真|好|是|个|这个|小|大){0,4}(?:笨蛋?|坏蛋|讨厌)[了呀哦啊呢嘛]*$|^我讨厌你$/;
const affection = /^(?:我|真的?|很|好|最|特别|越来越|真心){0,4}(?:喜欢|爱)(?:你|露娜)(?:了|呀|啊|哦|呢|哟|$)|^(?:想要?|来个|给我个)?(?:抱抱|贴贴)(?:你|我|露娜|吧|嘛|呀|$)/;
const address = /^(?:(?:刚才|今天|这次)的?|我觉得|我就知道|还是|果然|看来|原来)?(?:露娜(?:大小姐)?|大小姐|你)?/;
const emphasis = /^(?:做得|一定|果然|居然|实在是|可真|真的|真是|真|也|是|最|好(?!看)|很|太|特别|非常|这么|今天|长得|未免){0,5}/;
const question = /怎么回事|怎么会|为什么会|到底是|会不会|反过来呢|什么意思|没听懂|没看懂|不明白|不太懂|搞不懂|困惑|哪里(?:出错|不对)|哪儿不对|真的假的|这样对吗|^(?:咦|奇怪|怎么了|为什么|你确定|是这样吗)$/;

// Who is telling the story matters. An invitation to hear a joke is still
// an invitation to listen, and a request for Luna to tell one is neither.
const invitation = [
  /^(?:我?(?:想|要|来|可以)?(?:给你|跟你|和你|对你)|你?想听我)(?:说|讲)(?:一?[个件段]|点)(?:小?故事|笑话|秘密|往事|心事|事[情儿]?|趣事)$/,
  /^你?(?:可以|愿意|能不能|能|想|要不要)?听我(?:说|讲|倾诉|聊)(?:完|说|讲|一下|一会儿?|两句|几句)?$/,
  /^我有(?:一?件|些|点)(?:事[情儿]?|心事|话)想(?:跟你说|和你说|告诉你|说给你听)$/,
  /^(?:我想(?:跟你|和你)(?:聊聊|聊聊天|聊一会儿?|说说话)|(?:今天的事)?说来(?:话长|有点长)|你在听)$/,
];
const amused = [
  /^我?(?:逗你玩儿?|逗你|开个?玩笑)(?:的|而已)?$/,
  /^你(?:刚才|也|是不是|被我|都|偷偷){0,3}(?:笑了|逗笑了|笑出声了)$/,
  /^(?:刚才|刚刚)?(?:这个|那个)?笑话(?:好笑|有趣|怎么样)$/,
  /^哈{3,}$/,
];
// A present-tense nudge only. Never promise to schedule a future reminder.
const takeABreak = [
  /^(?:我|今天|今晚|又|还|再|想|要|准备|打算){0,5}(?:熬(?:一?会儿?)?夜|通宵)(?:了|工作|学习|打游戏)?$/,
  /^我?(?:又|总是)?忘(?:了|记)(?:休息|喝水|睡觉)了?$/,
  /^(?:请|快|帮忙)?提醒我(?:(?:要|该|记得|别忘了)?(?:休息|睡觉|喝水)(?:了|一下)?|别再?熬夜)$/,
  /^别让我再?熬夜$/,
  /^我?(?:就|只)?再(?:看|玩|忙|做|工作)(?:一?会儿?|一局)(?:就(?:去)?(?:睡觉?|休息|关机))?$/,
];

function userCue(text: string): Cue {
  const words = clauses(text);
  if (words.some(s => needsCare.test(s.replace(statePrefix, '')) && !/[吗么嘛]$/.test(s))) return concerned;
  if (words.some((s,i) => sleepyQuestion.test(s) ||
      (i>0 && /^(?:露娜|大小姐)$/.test(words[i-1]) && sleepyQuestion.test('你'+s)))) return sleepy;
  if (words.some(s => teaseTouch.test(s) || teaseWords.test(s))) return indignant;
  const praise = words.map(s => s.replace(address, '').replace(emphasis, '')
    .replace(/(?:极了|死了)?[呀啊哇诶耶哦呢啦喔吧了嘛的哟]*$/, ''));
  if (words.some(s => affection.test(s)) ||
      praise.some(s => /^(?:可爱|漂亮|好看|美丽?|温柔)$/.test(s))) return shy;
  if (words.some(s => /^(?:真)?不愧是?(?:露娜|你|大小姐)/.test(s) || /^(?:露娜|你)?做得(?:真|很|太)?好[啊呀了]*$/.test(s)) ||
      praise.some(s => /^(?:厉害|了不起|聪明|优秀|能做到|棒|靠谱|能干|完美|解出来|做到|干得漂亮|干得好)$/.test(s))) return proud;
  const spoken = words.map(s => s.replace(/^(?:露娜(?:大小姐)?|大小姐)/, '').replace(/[吗啦吧呀啊嘛呢]+$/, ''));
  const matches = (lines: RegExp[]) => spoken.some(s => lines.some(line => line.test(s)));
  if (matches(invitation)) return listen;
  if (matches(takeABreak)) return remind;
  if (matches(amused) && !spoken.some(s => /(?:不许|别|不要)笑|苦笑/.test(s))) return laugh;
  if (words.some(s => !/(?:不再|并不|没有|毫不)(?:感到)?困惑/.test(s) && question.test(s))) return puzzled;
  return null;
}

// Undefined excludes this turn from the reply-based fallback as well.
export function inputCue(text: string): Cue | undefined {
  if (text.length > 360 || !text.trim() || /`|翻译|造句|改写|复述|原文|举例|^>/m.test(text)) return;
  const cue = userCue(text);
  if (cue === null && /(?:不|没|别|没有)(?:困|累|喜欢|爱|讨厌|捏|戳|难过|可爱|漂亮|好看|想睡)/.test(text)) return;
  return cue;
}
