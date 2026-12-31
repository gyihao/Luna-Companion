// SPDX-License-Identifier: MPL-2.0
import { formatLunaText } from '../shared/persona'
import { laugh, listen } from '../shared/reaction-cues'
import type { PersonaTone } from '../shared/types'
import type { EntertainmentCue, EntertainmentScene } from './entertainment'

export type EntertainmentAct = 'M02' | 'M03' | 'V02' | typeof listen | typeof laugh

// Pass the actual headset visibility, including asset availability.
export function entertainmentAct(cue: EntertainmentCue, headphones: boolean, roll = Math.random()): EntertainmentAct {
  if (cue.kind === 'expression') return cue.scene === 'music' ? 'M03' : 'V02'
  if (cue.scene === 'music') return headphones && roll < .6 ? 'M02' : listen
  return cue.scene === 'game' ? laugh : listen
}

export interface EntertainmentLineOptions {
  userTitle: string
  tone?: PersonaTone
  gameName?: string
  allowMetadata?: boolean
  metadata?: { scene: 'music' | 'video'; title?: string; artist?: string }
}

const lines: Record<EntertainmentScene, Record<PersonaTone, string> & { other: string[] }> = {
  music: {
    'balanced-warm': '和{user}一起听，我倒舍不得按暂停了。',
    'classic-tsundere': '选曲的眼光嘛……算{user}过关了。',
    'gentle-companion': '能这样陪{user}听听歌，真好。',
    other: ['嘘……让我再听一会儿。', '这一首，待会儿再放一遍好吗？', '下次也让我挑一首吧。'],
  },
  video: {
    'balanced-warm': '陪{user}看着看着，我也有些入迷了。',
    'classic-tsundere': '我只陪{user}看一会儿。嗯……再一会儿。',
    'gentle-companion': '和{user}一起看，时间过得真快呀。',
    other: ['我有点好奇了，接着看吧。', '先看，等会儿再告诉我你喜欢哪一段。', '要是再有杯红茶，就更好了。'],
  },
  game: {
    'balanced-warm': '看{user}玩，倒也别有一番乐趣。',
    'classic-tsundere': '我答应{user}，这回忍住不指挥。尽量。',
    'gentle-companion': '照{user}的节奏来就好，我在呢。',
    other: ['放心玩吧，不用分心招呼我。', '呵呵，今天我也当一回观众。', '有空了，教我玩一会儿好不好？'],
  },
}

// Treat player strings as short labels only. Do not clip a path, URL, markup
// or a multi-line title into something that looks like ordinary dialogue.
function label(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 64 || /[\p{C}\p{Zl}\p{Zp}]/u.test(raw)) return
  const value = raw.normalize('NFKC').trim().replace(/ +/g, ' ')
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M} '’&·・()+-]{0,17}$/u.test(value) ||
      /^(?:unknown|undefined|null|未知|未知艺术家|无标题)$/i.test(value)) return
  return value
}

function namedLine(scene: EntertainmentScene, options: EntertainmentLineOptions) {
  if (scene === 'game') {
    const game = label(options.gameName)
    return game && `《${game}》呀。让我也旁观一会儿。`
  }
  if (options.allowMetadata !== true || options.metadata?.scene !== scene) return
  const title = label(options.metadata.title)
  if (!title) return
  if (scene === 'video') return `《${title}》，我想和你一起看下去。`
  const artist = label(options.metadata.artist)
  if (artist && artist.length + title.length <= 18) return `${artist}的《${title}》，我还想再听一遍。`
  return `《${title}》，这一首我还想再听一遍。`
}

// Call only when Entertainment.shown() grants a line. Keep a template index
// per scene, never a title, artist, game name or previously spoken string.
export class EntertainmentLines {
  private readonly previous: Partial<Record<EntertainmentScene, number>> = {}

  constructor(private readonly random = Math.random) {}

  opening(scene: EntertainmentScene, options: EntertainmentLineOptions) {
    const title = namedLine(scene, options)
    if (title) return formatLunaText(title, options.userTitle)
    const open = {
      video: ['我也想看看。旁边的位置留给我吧。', '选好要看的了？让我也凑近一点。', '陪{user}一起看，应该很有意思。'],
      game: ['今天由我来当{user}的观众吧。', '让我瞧瞧，今天打算怎么玩？', '我就在这里看着。放心玩吧。'],
      music: ['也让我听一听吧。', '和{user}一起听，正合我的心意。', '这一首，我想安安静静地听完。'],
    }
    const pool = open[scene].map((_, i) => i).filter(i => this.previous[scene] !== -i - 1)
    const choice = pool[Math.floor(this.random() * pool.length)] ?? pool[0]
    this.previous[scene] = -choice - 1
    return formatLunaText(open[scene][choice], options.userTitle)
  }

  pick({ scene }: EntertainmentCue, options: EntertainmentLineOptions): string {
    const set = lines[scene]
    const tone = options.tone ?? 'balanced-warm'
    const choices = [typeof set[tone] === 'string' ? set[tone] : set['balanced-warm'], ...set.other]
    const named = namedLine(scene, options)
    if (named) choices.push(named)
    const pool = choices.map((_, i) => i).filter(i => i !== this.previous[scene])
    const i = pool[Math.floor(this.random() * pool.length)] ?? pool[0]
    this.previous[scene] = i
    return formatLunaText(choices[i], options.userTitle)
  }
}
