// SPDX-License-Identifier: MPL-2.0
export const lifeDefaults = { stretchSeconds: 90, teaSeconds: 240 }
export type LifeIntervals = typeof lifeDefaults
export const lifeMin = 5, lifeMax = 86400

export function lifeSeconds(key: keyof LifeIntervals, value?: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= lifeMin && value <= lifeMax
    ? value : lifeDefaults[key]
}

export function normalizeLifeIntervals(input?: Partial<LifeIntervals>): LifeIntervals {
  return {
    stretchSeconds: lifeSeconds('stretchSeconds', input?.stretchSeconds),
    teaSeconds: lifeSeconds('teaSeconds', input?.teaSeconds),
  }
}
