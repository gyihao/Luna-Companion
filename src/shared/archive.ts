// SPDX-License-Identifier: MPL-2.0
export type ArchiveSource = 'file' | 'automatic' | 'rollback';
export type ArchiveAction =
  | { type: 'status' | 'cancel' | 'backup' }
  | { type: 'export'; password: string }
  | { type: 'preview'; source: ArchiveSource; password?: string }
  | { type: 'restore'; token: string; withStyle: boolean };
export type ArchiveSummary = {
  memories: number; pages: number; front: boolean; skipped: number; damaged?: boolean;
  skippedSources?: import('./memory-policy').MemorySource[]; kept?: number;
};
export type ArchiveResult = {
  notice: string;
  automatic?: boolean;
  rollback?: boolean;
  preview?: ArchiveSummary & { source: ArchiveSource; token: string; created: number; style: boolean };
};
