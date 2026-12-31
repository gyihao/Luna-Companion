// SPDX-License-Identifier: MPL-2.0
import type { MenuItemConstructorOptions as Item } from 'electron';
import type { EntertainmentPreferences, ManualScene } from '../shared/entertainment';

export function entertainmentMenu(manual: ManualScene | undefined, settings: EntertainmentPreferences,
  select: (choice?: ManualScene) => void,
  wear: (choice: EntertainmentPreferences['headphones']) => void): Item {
  const scene = (choice: ManualScene, label: string): Item => ({
    label, type: 'radio', checked: manual === choice, click: () => select(choice),
  });
  const mode = (choice: EntertainmentPreferences['headphones'], label: string): Item => ({
    label, type: 'radio', checked: settings.headphones === choice, click: () => wear(choice),
  });
  return { label: '娱乐陪伴', submenu: [
    scene('music', '一起听歌'), scene('video', '一起看视频'),
    { label: manual ? '结束手选，恢复自动' : '跟随自动设置', type: 'radio', checked: !manual, click: () => select() },
    { type: 'separator' },
    { label: '猫耳耳机', submenu: [
      mode('auto', '随音乐佩戴'), mode('always', '一直佩戴'), mode('off', '不佩戴'),
    ] },
  ] };
}
