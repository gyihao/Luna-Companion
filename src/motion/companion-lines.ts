// SPDX-License-Identifier: MPL-2.0
import { formatLunaText } from '../shared/persona'
import type { PersonaTone } from '../shared/types'
import { pickFunFact, type FunFactTheme } from './fun-facts'

// The second half of each exchange belongs only to this thought. It is
// discarded if the user starts something else before Luna can finish.
type Aside = readonly [string, string]
const asides: Aside[] = [
  ['{user}，能借我一点时间吗？', '嗯，已经借到了。刚才那几秒就够了。'],
  ['我在想，今天配红茶的小点心该选哪一种。', '还是烤得微焦的司康吧。果酱留给你挑。'],
  ['丝带的颜色，我还在犹豫呢。', '就用深紫吧。藏在领口，转身时才看得见。'],
  ['{user}，你喜欢清晨，还是傍晚？', '我喜欢傍晚。忙完了，就能坐下来慢慢聊。'],
  ['有件事想和你商量。', '下次散步，能不能故意绕一点远路？'],
  ['要是把今天缝成一条裙子……', '我会给它多留两个口袋，装些意外的小惊喜。'],
  ['我想给窗边添一把椅子。', '一张给我，一张给{user}。正好。'],
  ['刚才想起一个很漂亮的花纹。', '等我描下来，第一个给你看。'],
  ['有时候，什么都不说也挺好。', '不过，偶尔还是想听你叫一声露娜。'],
  ['要是现在有一碟草莓……', '最大的那颗归你。这次我不和你抢。'],
  ['{user}，靠过来一点。', '好了。这样我说悄悄话就不费劲了。'],
  ['今天的茶杯，我想用白瓷的。', '浅浅的金边，衬着茶色一定很好看。'],
  ['你猜，我最喜欢做衣服的哪一步？', '最后那一针。剪断线的时候，总算能松口气了。'],
  ['有空的时候，陪我逛一趟布料店吧。', '放心，我会尽量在日落之前挑完。'],
  ['{user}，偶尔也该把肩膀放松一下。', '对了，我也该听听自己说的话。'],
  ['今天有没有什么值得高兴的小事？', '哪怕只是茶泡得刚刚好，也可以算一件。'],
  ['我倒想听听你小时候的事。', '不必挑最有趣的。挑你还记得的就好。'],
  ['我想在书里夹一枚花瓣。', '等下次翻到这里，说不定就想起今天了。'],
]
const tones: Record<PersonaTone, Aside[]> = {
  'balanced-warm': [
    ['{user}，这个位置我很喜欢。', '一抬眼就能看见你。'],
    ['等你有空，陪我坐一会儿吧。', '我不赶时间。你慢慢来。'],
    ['我有点想吃刚出炉的饼干了。', '要是和你分一半，应该更香。'],
  ],
  'classic-tsundere': [
    ['真是的，还要我亲自来提醒你吗？', '休息也是正事。别在这件事上偷懒。'],
    ['刚才那句话，你可要听仔细了。', '……算了。夸你的话，今天只说一次。'],
    ['{user}，今天准你任性一次。', '比如，请我再陪你一会儿什么的。'],
  ],
  'gentle-companion': [
    ['{user}，今天也辛苦了。', '剩下的事，我们一件一件来。'],
    ['不用急着回答我。', '想好再说，我会认真听的。'],
    ['想安静一会儿的话，我就坐在这里。', '等你想说话了，叫我一声就好。'],
  ],
}
const closer: Aside[] = [
  ['{user}，看我一眼。就一眼。', '……再多一眼也可以。'],
  ['这点时间，我要先预订下来。', '做什么？当然是和我待在一起。'],
  ['刚才没什么事，只是想叫叫{user}。', '嗯。叫完了，心情好多了。'],
  ['我今天大概会比平时多说几句话。', '难得想撒个娇，你就纵容我一次吧。'],
  ['能再挨近一点吗？', '就这样。这个距离我很满意。'],
]
const singles = [
  '好久没有慢慢挑一匹布了，改天陪我去逛逛吧。', '要是给{user}做一件外套，我想把口袋缝得深一点。',
  '偶尔偷个懒也无妨，我替你保密。', '刚泡好的茶，还是第二口最香。', '能这样安静陪着{user}，我很高兴。',
  '下次遇见有趣的小事，记得讲给我听。', '先把肩膀放下来，再慢慢呼一口气。', '待会儿一起挑些配茶的小点心吧。',
  '今天想换一条深紫色的丝带，衬着领口刚好。', '有点想念雨声了，尤其是轻轻落在窗台上的那种。', '我想在袖口绣一枚小小的月亮。',
  '再忙，也要给自己留一点发呆的时间呀。', '今天的红茶里加了一点点柑橘皮，闻起来很清爽。', '听见{user}喊我名字的时候，心情总会变好。',
  '书页翻过的声音，意外地让人安心呢。', '下次出门，挑一条有花开的路慢慢走吧。', '蝴蝶结收小半寸之后，领口线条果然利落多了。',
  '刚才翻出旧草图本，里面还夹着去年画的裙摆花纹。', '要是现在能散散步，真想和你并肩走一段。', '桌上似乎还缺一束浅色的小花。',
  '窗外的光线挪了一格，这一会儿过得真快。', '今天的领结打得端端正正，我自己都很满意。',
  '把桌面收拾整齐以后，连思绪都会跟着亮堂起来。', '偶尔什么都不急着做，只听听风声也不错。',
  '手账里记满了琐碎的小事，翻起来却觉得很踏实。', '你忙你的就好，我在这里安安静静陪着。',
]
const asahiSceneLines = [
  '那只小布偶又悄悄晃过来了，倒是比平时还精神。',
  '小朝日就在旁边飘着呢，别看它圆滚滚的，凑热闹可积极了。',
  '唔，小朝日好像在偷偷学我歪头……真拿它没办法。',
]
const furnitureSceneLines: Record<string, string[]> = {
  write: ['在书桌前摊开手账写上几笔，心就会慢慢静下来。', '这支钢笔的出水很顺，今天的手账能写得工整些。'],
  read: ['靠在椅背上翻几页书，连茶香都觉得更柔和了。', '这段描写挺有意思的，待会儿折个书角记下来。'],
  tea: ['红茶的温度刚刚好，这会儿小歇片刻最惬意了。', '茶杯温热得很舒服，连指尖都暖起来了。'],
}
export const eventLines = {
  stand: ['坐得够久了。起来活动一下吧。', '让我站起来理一理裙摆。', '好了，这下精神多了。'],
  sit: ['借我坐一会儿吧，{user}。', '坐近些，正好陪你说说话。', '这把椅子倒是很合我的心意。'],
  cross: ['这样坐着，倒更自在些。', '先让我换个舒服的姿势。', '嗯，这样正好。我们慢慢聊。'],
  tea: ['茶温正好。{user}也来一杯？', '这一口可得慢慢品。', '闻着茶香，心也静下来了。', '这一杯，敬今天努力过的我们。'],
  stretch: ['肩膀有些紧了……跟我一起放松一下？', '伸一伸，舒服多了。', '一不留神，又坐得太端正了。'],
  laugh: ['呵呵，想到一点有趣的事。', '别这样看着我。让我再笑一会儿。', '看样子，今天心情不错呢。'],
  listen: ['嗯，我听着呢。', '有什么想讲给我的事吗？', '不急，慢慢说。'],
  proud: ['怎么样，今天的发带还合适吗？', '这一处细节，我可是很满意的。', '哼，偶尔也该夸夸我吧。'],
  shy: ['突然这样看着我，怪难为情的。', '……不许笑。', '给我一点时间整理好表情。'],
  puzzled: ['唔……让我想一想。', '这里总觉得还能再好一点。', '换个角度想，也许就明白了。'],
  concerned: ['{user}，需要我帮忙吗？', '先缓一缓吧，我在这里。', '不必事事都自己扛着。'],
  remind: ['约好了，待会儿记得歇一歇。', '还有一件事。可别忘了照顾自己。'],
  sleepy: ['啊……我才没有睡着。', '稍微闭一下眼睛，应该没关系吧。'],
  indignant: ['哼，这次就先听听你的解释。', '真是的，又让我操心。'],
}
export type CompanionEvent = keyof typeof eventLines
export const invitations = {
  tea: { label: '一起喝茶', lines: ['{user}，要不要陪我喝杯红茶？', '该歇一小会儿了。一起喝茶吗？', '今天的下午茶，两个人一起好吗？'] },
  stretch: { label: '一起舒肩', lines: ['和我一起松松肩膀，怎么样？', '要不要一起伸个懒腰？', '陪我活动一下吧，{user}。'] },
  'reaction:listen': { label: '陪我坐坐', lines: ['想和我安静地待一会儿吗？', '有空陪我坐一小会儿吗？', '先把琐事放一放，来我身边好吗？'] },
}
export type InvitationAction = keyof typeof invitations

export class CompanionLines {
  private recent: string[] = []
  private recentFactIds: string[] = []
  private recentFactThemes: FunFactTheme[] = []
  constructor(private random = Math.random) {}

  private pick<T>(pool: readonly T[], text: (item: T) => string): T {
    const skip = this.recent.slice(-Math.min(pool.length - 1, 12))
    const fresh = pool.filter(item => !skip.includes(text(item)))
    const selected = fresh[Math.floor(this.random() * fresh.length)] ?? fresh[0] ?? pool[0]
    this.recent = [...this.recent.slice(-11), text(selected)]
    return selected
  }

  thought(user: string, tone: PersonaTone, clingy: boolean, follow: boolean, scene?: { asahiVisible?: boolean; furniture?: string | null }) {
    if (!follow) {
      if (this.random() < 0.2) {
        const fact = pickFunFact(this.recentFactIds, this.recentFactThemes, this.random)
        this.recentFactIds = [...this.recentFactIds.slice(-11), fact.id]
        this.recentFactThemes = [...this.recentFactThemes.slice(-5), fact.theme]
        return { text: formatLunaText(fact.text, user) }
      }
      const extra: string[] = []
      if (scene?.asahiVisible) extra.push(...asahiSceneLines)
      if (scene?.furniture && furnitureSceneLines[scene.furniture]) extra.push(...furnitureSceneLines[scene.furniture])
      if (extra.length > 0 && this.random() < 0.28) {
        return { text: this.phrase(extra, user) }
      }
      return { text: this.phrase(singles, user) }
    }
    const pool = [...asides, ...(tones[tone] ?? tones['balanced-warm']), ...(clingy ? closer : [])]
    const [first, second] = this.pick(pool, row => row[0])
    return { text: formatLunaText(first, user), next: formatLunaText(second, user) }
  }

  phrase(pool: string[], user: string) {
    return formatLunaText(this.pick(pool, s => s), user)
  }
}
