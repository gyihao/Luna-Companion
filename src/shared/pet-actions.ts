// SPDX-License-Identifier: MPL-2.0
import type { gestures } from './reaction-cues';

// The ordering and numbering match the approved gesture sheets 01–09.
export const performances = {
  proud: '得意挑发', shy: '微恼辩解', puzzled: '疑惑托肘抵颌',
  concerned: '关切伸掌', indignant: '轻嗔抱臂', sleepy: '微困揉眼',
  laugh: '莞尔轻笑', listen: '托腮倾听', remind: '竖指提醒',
} satisfies Record<keyof typeof gestures, string>;
export const smallActions = { blink: '眨眼', smile: '浅笑', shy: '微恼', sleepy: '小憩', stretch: '轻舒肩' };
export const headsetModes = { auto: '随音乐', always: '常戴', off: '不佩戴' };
export type MenuAction = keyof typeof smallActions | `reaction:${keyof typeof performances}` |
  `life:${import('./furniture').FurnitureArt | 'free'}` |
  `headset:${keyof typeof headsetModes}`;
