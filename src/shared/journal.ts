// SPDX-License-Identifier: MPL-2.0
import type { MemorySource } from './memory-policy';

export type JournalMode = 'diary' | 'essay';
export type JournalPreferences = { diary: boolean; essay: boolean; cutoffHour?: number };
export type JournalStatus = {
  todayMaterials: number;
  lastAttemptAt?: number;
  lastOutcome?: string;
  unread: boolean;
  dailyCount: number | null;
  dailyCap: number;
  unsaidCount: number;
};
export type JournalMilestone = {
  id: string;
  day: string;
  title: string;
  detail: string;
  kind: 'days' | 'met' | 'focus' | 'work';
};
export type FrontPage = {
  name: string;
  met: string;
  dates: { day: string; label: string }[];
  past: string;
  dedication: string;
};
export type JournalEntry = {
  id: string;
  day: string;
  mode: JournalMode;
  title: string;
  body: string;
  favorite: boolean;
  lunaFavorite: boolean;
  imported: boolean;
  note: string;
  sources: MemorySource[];
};
export type HistoryCandidate = { key: string; day: string; summary: string; kind: 'statement' | 'plan' | 'wish' };
export type JournalView = {
  front?: FrontPage;
  entries: JournalEntry[];
  preview?: { token: string; items: HistoryCandidate[] };
  notice?: string;
  status?: JournalStatus;
  milestones?: JournalMilestone[];
};
export type JournalAction =
  | { type: 'open'; offset?: number }
  | { type: 'mark-read' }
  | { type: 'front'; value: Omit<FrontPage, 'dedication'> }
  | { type: 'favorite'; id: string; value: boolean }
  | { type: 'note'; id: string; value: string }
  | { type: 'delete'; id: string }
  | { type: 'write'; mode: JournalMode; day: string }
  | { type: 'preview'; archive: 'current' | 'legacy'; from: string; to: string; localOnly: true }
  | { type: 'import'; token: string; keys: string[] }
  | { type: 'cancel' };

export function journalPreferences(value?: JournalPreferences): JournalPreferences {
  const base: JournalPreferences = { diary: value?.diary === true, essay: value?.essay === true };
  if (typeof value?.cutoffHour === 'number' && Number.isInteger(value.cutoffHour) &&
      value.cutoffHour >= 18 && value.cutoffHour <= 23 && value.cutoffHour !== 21) {
    base.cutoffHour = value.cutoffHour;
  }
  return base;
}
