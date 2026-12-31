// SPDX-License-Identifier: MPL-2.0
import { APP_SCENES, type AppScene, type MediaCue, type QuietSnapshot, type ReturnKind, type SceneCue } from '../shared/types';
import { FocusCompanion } from './focus-companion';

type QuietListener = (quiet: boolean, locked: boolean) => void;

// Independent sequence per source, no buffering while the actor is absent.
// Old cancellations may still release their own gesture, never another one.
class DesktopCue<T> {
  private seq = 0;
  private listener?: (value: T) => void;

  subscribe = (listener: (value: T) => void) => {
    this.listener = listener;
    return () => { if (this.listener === listener) this.listener = undefined; };
  };

  accept({ seq, issuedAt }: MediaCue | SceneCue, value: T, allowed: boolean, cancel: boolean) {
    if (!Number.isSafeInteger(seq) || seq <= this.seq) return;
    this.seq = seq;
    const age = Date.now() - issuedAt;
    if (cancel || (allowed && Number.isFinite(issuedAt) && age >= 0 && age <= 2000))
      this.listener?.(value);
  }
}

// The actor and IPC handlers need the current value before React commits,
// even when no animation frames run between suspend and resume.
export class QuietState {
  private revision = -1;
  private flags: { locked: boolean; doNotDisturb: boolean; restMode?: import('../motion/quiet-rest').RestMode } = { locked: true, doNotDisturb: false };
  private readonly listeners = new Set<QuietListener>();
  private absent = false;
  private greet?: (kind: ReturnKind) => boolean;
  private readonly media = new DesktopCue<boolean>();
  private readonly scenes = new DesktopCue<AppScene | null>();
  readonly focus = new FocusCompanion();
  onFocus = this.focus.subscribe;

  get ready() { return this.revision >= 0; }
  get locked() { return this.flags.locked; }
  get active() { return this.locked || this.flags.doNotDisturb; }
  get away() { return this.absent; }
  allowsBubble(kind: import('../shared/remarks').BubbleKind) {
    return !this.active || (!this.locked && !this.absent && kind === 'reply');
  }

  background = () => this.flags;
  subscribe = (listener: QuietListener) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  // A mounted actor must accept immediately. No replay on late asset loads.
  onReturn = (listener: (kind: ReturnKind) => boolean) => {
    this.greet = listener;
    return () => { if (this.greet === listener) this.greet = undefined; };
  };
  tryReturn(kind: ReturnKind) {
    return !this.active && !this.focus.focusing && this.greet?.(kind) === true;
  }

  onMedia = this.media.subscribe;
  onScene = this.scenes.subscribe;

  acceptMedia(cue: MediaCue, allowed: boolean) {
    if (typeof cue.listen === 'boolean')
      this.media.accept(cue, cue.listen, allowed && !this.active && !this.focus.focusing, cue.listen === false);
  }

  acceptScene(cue: SceneCue, allowed: boolean) {
    if (cue.scene === null || APP_SCENES.includes(cue.scene))
      this.scenes.accept(cue, cue.scene, allowed && !this.active && !this.focus.focusing, cue.scene === null);
  }

  update(next: QuietSnapshot) {
    if (!Number.isSafeInteger(next.revision) || next.revision <= this.revision) return false;
    this.revision = next.revision;
    // A withdrawn pet can receive a whole work round without a frame.
    // Use the same no-replay path as a locked session, even if still visible
    // for a moment while the native window is being hidden.
    const locked = next.locked || next.suspended || next.foreground === 'hide';
    this.absent = next.away === true;
    const doNotDisturb = this.absent || next.manual || next.foreground === 'quiet';
    const restMode = locked ? undefined : this.absent ? 'away' : next.manual ? 'manual' : undefined;
    if (this.locked === locked && this.flags.doNotDisturb === doNotDisturb && this.flags.restMode === restMode) return false;
    this.flags = { locked, doNotDisturb, restMode };
    for (const listener of this.listeners) listener(this.active, this.locked);
    return true;
  }
}
