// SPDX-License-Identifier: MPL-2.0
export type FunFactTheme = 'fashion' | 'color' | 'tea' | 'art' | 'japanese'

export interface FunFact {
  id: string
  theme: FunFactTheme
  text: string
  /** 事实来源简注（仅供维护核验，不展示给用户） */
  source: string
}

export const FUN_FACTS: readonly FunFact[] = [
  { id: 'f01', theme: 'fashion', text: '女装衬衫的纽扣大多钉在左侧，据说源于旧时贵族由侍女代为扣扣的习惯。', source: 'V&A Costume History' },
  { id: 'f02', theme: 'fashion', text: '燕尾服最初其实是英国骑马装，把前摆剪短斜裁，只是为了上马时利落些。', source: 'Britannica: Tailcoat' },
  { id: 'f03', theme: 'fashion', text: '早年牛仔裤口袋上的小铜铆钉，原本是为了加固矿工装工具时最容易扯破的缝角。', source: 'US Patent 139,121 (1873)' },
  { id: 'f04', theme: 'fashion', text: '真丝绸缎摸起来凉润，是因为蚕丝蛋白截面呈三角形，能像小棱镜一样折射光线。', source: 'Textile Science' },
  { id: 'f05', theme: 'fashion', text: '苏格兰格纹在历史上常与家族和地区对应，经纬线的配色比例都有专门登记。', source: 'Scottish Register of Tartans' },
  { id: 'c01', theme: 'color', text: '中世纪欧洲最昂贵的群青蓝颜料来自阿富汗青金石，画作里往往只舍得用在最重要的衣袍上。', source: 'National Gallery: Ultramarine' },
  { id: 'c02', theme: 'color', text: '古代地中海的泰尔紫需要从成千上万只骨螺中提取，因此成了皇室专用的色泽。', source: 'Britannica: Tyrian Purple' },
  { id: 'c03', theme: 'color', text: '人眼在微暗光线下对蓝绿色最敏感，黄昏时红色会先一步沉下去，这叫浦肯野效应。', source: 'Purkinje effect' },
  { id: 'c04', theme: 'color', text: '日本传统色里的「樱色」其实非常浅淡，近乎带着一丝暖粉的白，正像盛放时的染井吉野。', source: '日本の伝統色' },
  { id: 'c05', theme: 'color', text: '十九世纪化学合成的苯胺紫原本是研制奎宁时的意外产物，却一夜之间风靡了巴黎时装界。', source: 'William Henry Perkin (1856)' },
  { id: 't01', theme: 'tea', text: '英式下午茶的兴起，据说是因为七世贝德福德公爵夫人觉得午饭与晚宴间隔太久，便在午后加了一壶茶与点心。', source: 'Historic UK: Afternoon Tea' },
  { id: 't02', theme: 'tea', text: '大吉岭红茶常被称作「茶中香槟」，春摘茶汤清亮，带着淡淡的花果与麝香葡萄香。', source: 'Tea Board of India' },
  { id: 't03', theme: 'tea', text: '伯爵茶独特的柑橘清香并不是柠檬，而是佛手柑表皮提取的天然精油。', source: 'Britannica: Earl Grey' },
  { id: 't04', theme: 'tea', text: '冲泡红茶时用刚沸腾的滚水高冲，能让茶叶在壶中翻滚舒展，茶香释放得更均匀。', source: 'UK Tea & Infusions Association' },
  { id: 't05', theme: 'tea', text: '瓷器茶杯之所以越薄越显茶色，是因为高岭土在高温下烧结致密，透光而不吸味。', source: 'Ceramic Chemistry' },
  { id: 'a01', theme: 'art', text: '油画颜料在管装发明之前，画家得把颜料装在猪膀胱里，外出写生才变得流行其实多亏了锡管。', source: 'John Goffe Rand (1841)' },
  { id: 'a02', theme: 'art', text: '浮世绘的「浮世」一词原指尘世无常，江户时代却渐渐转意为享受当下的风雅生活。', source: 'Britannica: Ukiyo-e' },
  { id: 'a03', theme: 'art', text: '交响乐团调音时大家都会向双簧管看齐，因为它的音高稳定，穿透力又清楚。', source: 'Orchestral Tuning Convention' },
  { id: 'a04', theme: 'art', text: '钢琴其实既算弦乐器也算打击乐器，按下琴键时，包着毛毡的小锤会轻敲琴弦发声。', source: 'Grove Music Online' },
  { id: 'a05', theme: 'art', text: '水彩画的白色通常不是涂出来的，而是提前把纸面留空，让纸本身的亮白透出来。', source: 'Watercolor Technique' },
  { id: 'j01', theme: 'japanese', text: '日语里的「木漏れ日」专门用来形容阳光穿过树叶缝隙洒落地面的斑驳光影。', source: '広辞苑' },
  { id: 'j02', theme: 'japanese', text: '传统和服的布料幅宽大多固定在约三十六厘米，裁剪几乎不留边角废料，拆开还能重缝。', source: 'Kimono Tailoring' },
  { id: 'j03', theme: 'japanese', text: '日语把茶杯里竖起来漂浮的茶梗叫做「茶柱」，遇见了常被当成今天会有好事的吉兆。', source: '日本民俗辞典' },
  { id: 'j04', theme: 'japanese', text: '「金継ぎ」是用生漆和金粉修补破损瓷器的工艺，把裂痕也当作器物经历的一部分留下来。', source: 'Kintsugi Craft' },
  { id: 'j05', theme: 'japanese', text: '樱花花期之所以常显得短暂，是因为染井吉野多为同一基因嫁接，气温一到便一同盛开又一同飘落。', source: 'Somei-Yoshino Botany' },
]

export function pickFunFact(
  recentIds: readonly string[],
  recentThemes: readonly FunFactTheme[],
  random: () => number = Math.random,
): FunFact {
  const skipThemes = recentThemes.slice(-3)
  const skipIds = recentIds.slice(-12)
  let pool = FUN_FACTS.filter(f => !skipThemes.includes(f.theme) && !skipIds.includes(f.id))
  if (pool.length === 0) pool = FUN_FACTS.filter(f => !skipIds.includes(f.id))
  if (pool.length === 0) pool = [...FUN_FACTS]
  return pool[Math.floor(random() * pool.length)] ?? pool[0]
}
