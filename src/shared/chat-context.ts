// SPDX-License-Identifier: MPL-2.0
export const defaultChatContext = {
  time: false, pose: false, touch: false, work: false, goal: false,
  progress: false, entertainment: false, titles: false, remark: false,
};
export type ChatContextOptions = typeof defaultChatContext;
export function normalizeChatContext(raw?: Partial<ChatContextOptions>): ChatContextOptions {
  const options = { ...defaultChatContext };
  for (const key of Object.keys(options) as (keyof ChatContextOptions)[]) {
    options[key] = raw?.[key] === true;
  }
  if (!options.work) options.goal = options.progress = false;
  if (!options.entertainment) options.titles = false;
  return options;
}

// Only recognised animation values may leave the pet. No free-form window
// labels, pointer position, keyboard input or screen text are accepted.
export const touchNames = {
  pat: '轻拍发冠', rub: '揉头', poke: '戳脸', tap: '轻点身体',
  shoulder: '轻点肩膀', hand: '碰了手或袖口', hem: '轻点裙摆', shoe: '轻点鞋尖',
};
export const chatPoses = [
  '静静相伴', '迎上目光', '垂眸思索', '若有所悟', '侧眸', '温柔笑眼', '略显别扭',
  '垂眸取本', '垂眸读页', '停笔', '举笔思考', '举笔指挥', '抬眸回应', '合起手账', '收起手账',
  '垂眸看茶', '端起红茶', '轻抿红茶', '回味浅笑', '放回茶碟', '轻舒肩', '静谧闭目',
  '得意', '微恼', '疑惑', '关切', '轻嗔', '微困', '莞尔轻笑', '托腮倾听', '竖指提醒',
  '抱臂', '抵颌', '伸掌', '挑发', '揉眼', '抬眸相迎', '轻扶耳罩', '闭目欣赏',
] as const;
export const chatPostures = { close: '近景', stand: '站姿', sit: '端坐', cross: '交叠腿坐姿' };
export type ChatPetEvent =
  | { kind: 'touch'; id: keyof typeof touchNames }
  | { kind: 'pose'; posture: keyof typeof chatPostures; pose?: typeof chatPoses[number] };
