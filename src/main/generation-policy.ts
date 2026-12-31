// SPDX-License-Identifier: MPL-2.0
import { restrictions } from '../shared/pauses';
import type { LunaSettings } from '../shared/types';

// Compare private snapshots only in the main process. Changes to the window
// position or artwork do not invalidate a reply. No key digest crosses IPC.
export function sameGenerationPolicy(a: LunaSettings, b: LunaSettings) {
  if (restrictions(a) !== restrictions(b) || a.engines?.revision !== b.engines?.revision) return false;
  return (['activeProvider', 'openaiCompat', 'gemini', 'agyCli', 'fallbackToOffline', 'chatContext',
    'remarks', 'watchers', 'entertainment', 'apiBudget', 'memoryPolicy', 'journal', 'autonomy', 'persona'] as const)
    .every(key => JSON.stringify(a[key]) === JSON.stringify(b[key]));
}
