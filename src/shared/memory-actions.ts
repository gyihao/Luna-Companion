// SPDX-License-Identifier: MPL-2.0
import type { MemorySource } from './memory-policy';

export type MemoryAction =
  | { type: 'list'; offset?: number }
  | { type: 'add'; summary: string; kind: 'statement' | 'plan' }
  | { type: 'correct'; id: string; summary: string }
  | { type: 'mute'; id: string; muted: boolean }
  | { type: 'forget'; id: string }
  | { type: 'clear' };

export interface MemoryView {
  id: string;
  day: string;
  summary: string;
  kind: string;
  source: MemorySource;
  muted: boolean;
  corrected: boolean;
}
