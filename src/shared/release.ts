// SPDX-License-Identifier: MPL-2.0
export interface ReleaseInfo {
  version: string;
  configured: boolean;
  diagnostics: string;
}

export type UpdateResult =
  | { state: 'new'; version: string }
  | { state: 'current' | 'unconfigured' | 'unavailable' | 'busy' };

export type ProjectPage = 'home' | 'releases' | 'feedback' | 'help' | 'privacy' | 'credits' | 'source';
