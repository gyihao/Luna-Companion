// SPDX-License-Identifier: MPL-2.0
// Reusable 120 Hz short-term emotional continuity state (zero DOM / wall-clock).
// Shared by 1B continuous touch feedback and ready for 1C unified scheduling.

export type EmotionalPhase =
  | 'calm'
  | 'puzzled'
  | 'miffed'
  | 'sulking'
  | 'softening'
  | 'reconciled'
  | 'warm'

export interface ShortTermMoodSnapshot {
  phase: EmotionalPhase
  irritation: number
  warmth: number
  pokeStreak: number
  sulkSide: -1 | 1
  peek: number
  reconcile: number
  recentTouch?: 'poke' | 'pat' | 'rub'
  lastTouchAge: number
}

const unit = (n: number) => Math.min(1, Math.max(0, n))
const ease = (n: number) => {
  const x = unit(n)
  return x * x * (3 - 2 * x)
}
const arc = (t: number, rise: number, fall: number, end: number) =>
  ease(t / rise) * ease((end - t) / (end - fall))

export class ShortTermMood {
  private phase: EmotionalPhase = 'calm'
  private irritation = 0
  private warmth = 0
  private pokeStreak = 0
  private sulkSide: -1 | 1 = -1
  private peek = 0
  private peekTimer = 0
  private peekDone = false
  private wasSulking = false
  private reconcileTimer = 0
  private recentTouch?: 'poke' | 'pat' | 'rub'
  private lastTouchAge = 10

  reset(): void {
    this.phase = 'calm'
    this.irritation = 0
    this.warmth = 0
    this.pokeStreak = 0
    this.sulkSide = -1
    this.peek = 0
    this.peekTimer = 0
    this.peekDone = false
    this.wasSulking = false
    this.reconcileTimer = 0
    this.recentTouch = undefined
    this.lastTouchAge = 10
  }

  get level(): number { return this.irritation }
  get affection(): number { return this.warmth }
  get guarded(): boolean { return this.irritation > 0.54 }
  get affectionate(): boolean { return this.warmth > 0.53 }
  get sulking(): boolean { return this.phase === 'sulking' }
  get justReconciled(): boolean { return this.phase === 'reconciled' }

  onPoke(side: number): void {
    if (this.lastTouchAge > 9 && this.irritation < 0.2) this.pokeStreak = 0
    this.pokeStreak = Math.min(6, this.pokeStreak + 1)
    this.irritation = unit(this.irritation + 0.35)
    this.warmth *= 0.5
    this.sulkSide = side >= 0 ? -1 : 1
    this.peek = 0
    this.peekTimer = 0
    this.peekDone = false
    this.wasSulking = false
    this.reconcileTimer = 0
    this.lastTouchAge = 0
    this.recentTouch = 'poke'
    if (this.pokeStreak >= 3 || this.irritation > 0.80) this.phase = 'sulking'
    else if (this.pokeStreak === 2 || this.irritation > 0.54) this.phase = 'miffed'
    else this.phase = 'puzzled'
  }

  onPat(isRub: boolean): void {
    if (this.irritation > 0.45) {
      this.wasSulking = true
      this.phase = 'softening'
      if (!isRub) {
        // A single brief pat softens deep sulking first; a 2nd pat or sustained rub reconciles.
        this.irritation = unit(this.irritation - 0.22)
        if (this.irritation < 0.18) {
          this.phase = 'reconciled'
          this.reconcileTimer = 4.0
          this.wasSulking = false
          this.pokeStreak = 0
        }
      }
    } else if (this.wasSulking) {
      this.phase = 'reconciled'
      this.reconcileTimer = 4.0
      this.wasSulking = false
      this.pokeStreak = 0
    }
    this.warmth = unit(this.warmth + 0.30)
    this.peek = 0
    this.lastTouchAge = 0
    this.recentTouch = isRub ? 'rub' : 'pat'
  }

  step(h: number, activeAction: string | null, working: boolean): ShortTermMoodSnapshot {
    this.lastTouchAge += h
    const soothing = activeAction === 'pat' || activeAction === 'rub'
    this.irritation = unit(
      this.irritation - h * (soothing ? 0.42 : this.lastTouchAge > 1.3 ? 0.11 : 0),
    )
    this.warmth = unit(this.warmth + h * (activeAction === 'rub' ? 0.36 : -0.09))

    // One-shot "偷偷看回来" peek during idle sulking (strictly once per episode, never loops).
    if (!working && !activeAction && this.phase === 'sulking' && !this.peekDone && this.lastTouchAge >= 2.2) {
      this.peekTimer += h
      if (this.peekTimer >= 1.35) {
        this.peekDone = true
        this.peek = 0
      } else {
        this.peek = arc(this.peekTimer, 0.25, 0.95, 1.35)
      }
    } else {
      this.peek = Math.max(0, this.peek - h * 4)
    }

    if (this.wasSulking && this.irritation < 0.18) {
      this.phase = 'reconciled'
      this.reconcileTimer = 4.0
      this.wasSulking = false
      this.pokeStreak = 0
    }

    if (this.reconcileTimer > 0) {
      this.reconcileTimer = Math.max(0, this.reconcileTimer - h)
    }

    // Natural phase progression & decay
    if (this.irritation > 0.78) {
      if (this.phase !== 'softening') this.phase = 'sulking'
    } else if (this.irritation > 0.50) {
      if (this.phase !== 'softening') this.phase = 'miffed'
    } else if (this.reconcileTimer > 0) {
      this.phase = 'reconciled'
    } else if (this.warmth > 0.53) {
      this.phase = 'warm'
    } else if (this.irritation <= 0.12 && this.phase !== 'puzzled') {
      this.phase = 'calm'
    } else if (this.phase === 'puzzled' && this.lastTouchAge > 3.2) {
      this.phase = 'calm'
    }

    if (this.lastTouchAge > 10 && this.irritation < 0.08) {
      this.pokeStreak = 0
      this.wasSulking = false
    }

    return this.snapshot()
  }

  snapshot(): ShortTermMoodSnapshot {
    return {
      phase: this.phase,
      irritation: this.irritation,
      warmth: this.warmth,
      pokeStreak: this.pokeStreak,
      sulkSide: this.sulkSide,
      peek: this.peek,
      reconcile: unit(this.reconcileTimer / 4.0),
      recentTouch: this.recentTouch,
      lastTouchAge: this.lastTouchAge,
    }
  }
}
