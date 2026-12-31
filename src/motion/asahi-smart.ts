// SPDX-License-Identifier: MPL-2.0
export type AsahiSmartMode = 'smart' | 'off'

export interface SmartVisitInput {
  dt: number
  mode: AsahiSmartMode
  realWorkCount: number
  blocked: boolean // quiet, hidden, locked, edge-peek
  actionNudge?: boolean // write/read/tea/stretch/focus-end/pat
  protectedSlots?: ReadonlySet<number>
}

export interface SmartVisitOutput {
  targetCount: number
  isWork: boolean
  showTag: boolean
  tagCount: number
}

/**
 * Pure smart-visit scheduler for Plush Asahi ("智能 / 关闭" mode):
 * - Work active (realWorkCount > 0): strictly matches real subagent count (1..3 visible, +N if >3),
 *   smoothly adopting any already-visible idle plush without despawning.
 * - Idle (realWorkCount === 0):
 *   - Initial visit cooldown: 180..420s (3..7 min)
 *   - Stay duration: 150..300s (2.5..5 min)
 *   - Revisit cooldown after all leave: 300..540s (5..9 min)
 *   - Starts with 1 plush; after 45..90s single roll ~25% for 2nd;
 *     after 2 plushes stay 60..120s single roll ~6% for 3rd (max 3, never +N, never fake work).
 *   - Never despawns a protected slot (grabbed/tossed/dizzy/returning/patted/hopping).
 */
export class AsahiSmartVisit {
  private idleCount = 0
  private stayLeft = 0
  private cooldown = 0
  private secondCheckAt = 0
  private secondRolled = false
  private thirdCheckAt = 0
  private thirdRolled = false
  private visitElapsed = 0
  private wasWorking = false

  constructor(private readonly random: () => number = Math.random) {
    this.cooldown = this.range(180, 420)
  }

  private range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.random()
  }

  reset(): void {
    this.idleCount = 0
    this.stayLeft = 0
    this.visitElapsed = 0
    this.secondCheckAt = 0
    this.secondRolled = false
    this.thirdCheckAt = 0
    this.thirdRolled = false
    this.wasWorking = false
    this.cooldown = this.range(300, 540)
  }

  private startVisit(): void {
    this.idleCount = 1
    this.visitElapsed = 0
    this.stayLeft = this.range(150, 300)
    this.secondCheckAt = this.range(45, 90)
    this.secondRolled = false
    this.thirdCheckAt = 0
    this.thirdRolled = false
  }

  step(input: SmartVisitInput): SmartVisitOutput {
    const dt = Math.max(0, Math.min(input.dt, 5))

    if (input.mode === 'off' || input.blocked) {
      this.reset()
      return { targetCount: 0, isWork: false, showTag: false, tagCount: 0 }
    }

    const workCount = Number.isSafeInteger(input.realWorkCount) && input.realWorkCount > 0 ? input.realWorkCount : 0
    if (workCount > 0) {
      // Smoothly adopt any already-visible idle plushes into work formation.
      this.wasWorking = true
      this.idleCount = 0
      this.stayLeft = 0
      return {
        targetCount: workCount,
        isWork: true,
        showTag: workCount > 3,
        tagCount: workCount > 3 ? workCount - 3 : 0,
      }
    }

    if (this.wasWorking) {
      this.wasWorking = false
      this.idleCount = 0
      this.stayLeft = 0
      this.cooldown = this.range(300, 540)
    }

    const hasProtected = (input.protectedSlots?.size ?? 0) > 0

    if (this.idleCount === 0) {
      this.cooldown = Math.max(0, this.cooldown - dt)
      if (input.actionNudge && this.cooldown > 0 && this.cooldown <= 45) {
        // Luna life actions can gently nudge an almost-ready visit, still gated by cooldown.
        this.cooldown = 0
      }
      if (this.cooldown <= 0) {
        this.startVisit()
      }
      return { targetCount: this.idleCount, isWork: false, showTag: false, tagCount: 0 }
    }

    this.visitElapsed += dt
    this.stayLeft -= dt

    if (this.idleCount === 1 && !this.secondRolled && this.visitElapsed >= this.secondCheckAt) {
      this.secondRolled = true
      if (this.random() < 0.25) {
        this.idleCount = 2
        this.thirdCheckAt = this.visitElapsed + this.range(60, 120)
        this.thirdRolled = false
      }
    } else if (this.idleCount === 2 && !this.thirdRolled && this.visitElapsed >= this.thirdCheckAt) {
      this.thirdRolled = true
      if (this.random() < 0.06) {
        this.idleCount = 3
      }
    }

    if (this.stayLeft <= 0) {
      if (hasProtected) {
        // Defer departure while any plush is grabbed/tossed/dizzy/returning/patted/hopping.
        this.stayLeft = 4
      } else {
        this.idleCount = 0
        this.stayLeft = 0
        this.cooldown = this.range(300, 540)
      }
    }

    return {
      targetCount: this.idleCount,
      isWork: false,
      showTag: false,
      tagCount: 0,
    }
  }
}
