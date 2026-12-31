// SPDX-License-Identifier: MPL-2.0
import type { LunaBridgeAPI } from '../shared/types';

declare global {
  interface Window {
    luna: LunaBridgeAPI;
  }
}

export {};
