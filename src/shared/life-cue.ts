// SPDX-License-Identifier: MPL-2.0
// The renderer receives only a short-lived instruction. No memory, event,
// model text or conversation identifiers cross this boundary.
export type LifeAction = 'read' | 'near' | 'gentle' | 'silent' | 'ask';
export interface LifeCue {
  action: LifeAction;
  since: number;
  until: number;
}
export type ChoicePurpose = 'think' | 'interact' | 'routine';
export function choices(purpose: ChoicePurpose) {
  if (purpose === 'routine') return ['read', 'gentle', 'silent'] as const;
  if (purpose === 'interact') return ['near', 'ask', 'silent', 'later'] as const;
  return ['gentle', 'silent', 'later'] as const;
}
