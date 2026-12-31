// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings } from './types';
import { journalPreferences, type JournalPreferences } from './journal';

type Fields = Record<string, unknown>;
function group(x: unknown): x is Fields {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
const reserved = new Set(['__proto__', 'constructor', 'prototype']);

// Lists are replaced as a unit. An explicit undefined clears an optional
// field (e.g. the Gemini picker), while an absent field inherits the live value.
function merge(base: Fields, patch: Fields): Fields {
  const next = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (reserved.has(key)) continue;
    const old = base[key];
    next[key] = group(old) && group(value) ? merge(old, value) : value;
  }
  return next;
}

export function mergeSettings(base: LunaSettings, patch: Partial<LunaSettings>): LunaSettings {
  return merge(base as unknown as Fields, patch as Fields) as unknown as LunaSettings;
}

function edits(base: Fields, draft: Fields) {
  const patch: Fields = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(draft)])) {
    if (reserved.has(key) || key === 'windowPosition') continue;
    const a = base[key], b = draft[key];
    if (Object.is(a, b)) continue;
    if (group(a) && group(b)) {
      const changed = edits(a, b);
      if (Object.keys(changed).length) patch[key] = changed;
    } else if (JSON.stringify(a) !== JSON.stringify(b)) patch[key] = b;
  }
  return patch;
}

export function settingsEdits(base: LunaSettings, draft: LunaSettings, bindRevision = false): Partial<LunaSettings> {
  const patch = edits(base as unknown as Fields, draft as unknown as Fields);
  if (bindRevision && base.engines) {
    patch.engines = { ...(group(patch.engines) ? patch.engines : {}), revision: base.engines.revision };
  }
  if (base.engines?.currentId !== draft.engines?.currentId) patch.openaiCompat = draft.openaiCompat;
  // Unit prices belong to one target. A missing half on a switch must
  // never be filled from the price of the previously active engine.
  if (bindRevision && (base.activeProvider !== draft.activeProvider ||
      base.engines?.currentId !== draft.engines?.currentId || base.openaiCompat.baseUrl !== draft.openaiCompat.baseUrl)) {
    patch.apiBudget = { ...(group(patch.apiBudget) ? patch.apiBudget : {}),
      inputPrice: draft.apiBudget.inputPrice, outputPrice: draft.apiBudget.outputPrice };
  }
  return patch;
}

export type JournalSave = { revision: number; prefs: JournalPreferences };

// A masked key change can be invisible to the renderer except for revision.
// Preserve protected edits only for the confirmed local journal operation,
// with exactly the expected successor and no other settings changes.
export function matchesJournalSave(base: LunaSettings, incoming: LunaSettings, save: JournalSave) {
  if (!base.engines || base.engines.revision !== save.revision ||
      incoming.engines?.revision !== save.revision + 1) return false;
  const expected = { ...base, journal: journalPreferences(save.prefs),
    engines: { ...base.engines, revision: save.revision + 1 } };
  return !Object.keys(settingsEdits(expected, incoming)).length;
}

export function refreshDraft(previous: LunaSettings, draft: LunaSettings, incoming: LunaSettings, ownSave?: JournalSave) {
  if (ownSave && matchesJournalSave(previous, incoming, ownSave)) {
    // Other controls may still edit the same preferences while IPC is pending.
    // Rebase those edits on the submitted values, including an explicit undo.
    return mergeSettings(incoming, settingsEdits({ ...previous, journal: ownSave.prefs }, draft));
  }
  const changes = settingsEdits(previous, draft);
  // A destination edited elsewhere must never inherit typed credentials
  // or consent meant for the old destination.
  if (previous.activeProvider !== incoming.activeProvider ||
      previous.engines?.revision !== incoming.engines?.revision ||
      previous.openaiCompat.baseUrl !== incoming.openaiCompat.baseUrl ||
      previous.agyCli.binaryPath !== incoming.agyCli.binaryPath) {
    if (changes.guide) {
      changes.guide = { ...changes.guide };
      delete changes.guide.pauseAI;
      delete changes.guide.pauseMemory;
      delete changes.guide.pauseShare;
      delete changes.guide.temporary;
    }
    delete changes.engines;
    delete changes.activeProvider;
    delete changes.gemini;
    delete changes.openaiCompat;
    delete changes.agyCli;
    if (changes.apiBudget) {
      const budget: Partial<LunaSettings['apiBudget']> = changes.apiBudget;
      delete budget.inputPrice;
      delete budget.outputPrice;
    }
    delete changes.memoryPolicy;
    delete changes.journal;
    delete changes.autonomy;
    delete changes.remarks;
    delete changes.chatContext;
  }
  return mergeSettings(incoming, changes);
}
