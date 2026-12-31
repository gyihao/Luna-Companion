// SPDX-License-Identifier: MPL-2.0
export interface AutonomyPreferences {
  mode: 'classic' | 'smart' | 'autonomous';
  think: boolean;
  interact: boolean;
  routine: boolean;
  recall: boolean;
  habits: boolean;
}

export const defaultAutonomy: AutonomyPreferences = {
  mode: 'classic', think: false, interact: false, routine: false, recall: false, habits: false,
};

// A change of mode can narrow existing choices, never opt in. In particular,
// returning to a more permissive mode must not restore an old grant.
export function normalizeAutonomy(raw?: Partial<AutonomyPreferences>, resetAI = false): AutonomyPreferences {
  if (raw?.mode !== 'smart' && raw?.mode !== 'autonomous') return { ...defaultAutonomy };
  const think = !resetAI && raw.think === true;
  const interact = !resetAI && raw.interact === true;
  const routine = !resetAI && raw.mode === 'autonomous' && raw.routine === true;
  return {
    mode: raw.mode, think, interact, routine,
    recall: (think || interact || routine) && raw.recall === true,
    habits: raw.habits === true,
  };
}
