// SPDX-License-Identifier: MPL-2.0
export const layers = {
  settings: '偏好设置', chat: '聊天窗口', status: '工作状态', bubble: '普通气泡',
  invite: '互动邀请', menu: '快捷菜单', pet: '露娜立绘',
} as const;
export type Surface = keyof typeof layers;
export type Manor = {
  theme: 'day' | 'night' | 'system' | 'clock';
  levels: Record<Surface, number>;
  blur: number;
  brighten: boolean;
  gameDim: number;
  quickMenu: boolean;
  fontSize: number;
};
export const defaultManor: Manor = {
  theme: 'clock', levels: { settings: 96, chat: 92, status: 88, bubble: 88, invite: 94, menu: 94, pet: 100 },
  blur: 16, brighten: false, gameDim: 0, quickMenu: true, fontSize: 14,
};
export function normalizeManor(raw?: Partial<Manor>): Manor {
  const result = structuredClone(defaultManor);
  const bounded = (n: unknown, min: number, max: number, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  if (!raw) return result;
  if (raw.theme === 'day' || raw.theme === 'night' || raw.theme === 'system') result.theme = raw.theme;
  result.brighten = raw.brighten === true;
  result.quickMenu = raw.quickMenu !== false;
  result.blur = bounded(raw.blur, 0, 32, result.blur);
  result.fontSize = bounded(raw.fontSize, 12, 22, result.fontSize);
  result.gameDim = bounded(raw.gameDim, 0, 70, result.gameDim);
  for (const key of Object.keys(layers) as Surface[])
    result.levels[key] = bounded(raw.levels?.[key], 10, 100, result.levels[key]);
  return result;
}
export function isNight(theme: Manor['theme'], dark: boolean, hour: number) {
  return theme === 'system' ? dark : theme === 'clock' ? hour < 7 || hour >= 19 : theme === 'night';
}
