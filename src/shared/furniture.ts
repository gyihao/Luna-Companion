// SPDX-License-Identifier: MPL-2.0
export const furnitureNames = {
  free: '自由活动', chair: '安静端坐', read: '交叠腿阅读', write: '书桌写字', tea: '茶几小憩',
} as const;
export const moments = { arrival: '樱花出场', near: '等摸头', gentle: '温柔陪伴' } as const;
export type FurnitureMode = keyof typeof furnitureNames;
export type FurnitureArt = Exclude<FurnitureMode, 'free'> | keyof typeof moments;
export interface FurnitureSettings {
  mode: FurnitureMode;
  enabled: boolean;
  arrival: boolean;
  reading: boolean;
  affection: boolean;
}
export function normalizeFurniture(value?: Partial<FurnitureSettings>): FurnitureSettings {
  const enabled = value?.enabled === true;
  return { enabled, mode: typeof value?.mode === 'string' && Object.hasOwn(furnitureNames, value.mode) ? value.mode : 'free',
    reading: value?.reading !== false, affection: value?.affection !== false, arrival: value?.arrival === true };
}
export const furnitureAction = (id: string) => {
  if (!id.startsWith('life:')) return;
  const key = id.slice(5);
  if (Object.hasOwn(moments, key) || Object.hasOwn(furnitureNames, key)) return key as FurnitureMode | keyof typeof moments;
};
