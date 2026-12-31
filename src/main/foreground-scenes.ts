// SPDX-License-Identifier: MPL-2.0
import type { AppScene, SceneCue } from '../shared/types';

const dwell = 15_000;
const cooldown = 30 * 60_000;

// Keep only the current broad category. There is no per-app table, history,
// background timer or queue. A new, fresh sample is required to offer a cue.
export class ForegroundScenes {
  private scene?: AppScene;
  private lastSample = 0;
  private since = 0;
  private consumed = false;
  private offered = false;
  private nextAllowed = 0;
  private seq = 0;

  constructor(private readonly send: (cue: SceneCue) => void) {}

  reset() {
    this.scene = undefined;
    this.lastSample = this.since = 0;
    this.consumed = false;
    if (!this.offered) return;
    this.offered = false;
    this.send({ seq: ++this.seq, scene: null, issuedAt: Date.now() });
  }

  sample(scene: AppScene | undefined) {
    const now = Date.now();
    if (!scene || this.scene !== scene || now < this.lastSample || now - this.lastSample > 5000) {
      this.reset();
      if (!scene) return;
      this.scene = scene;
      this.since = now;
    }
    this.lastSample = now;
    if (this.consumed || now - this.since < dwell) return;
    this.consumed = true;
    // Missing a slot during work or cooldown must not cause a late gesture.
    if (now < this.nextAllowed) return;
    this.nextAllowed = now + cooldown;
    this.offered = true;
    this.send({ seq: ++this.seq, scene, issuedAt: now });
  }
}
