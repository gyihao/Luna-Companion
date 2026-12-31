// SPDX-License-Identifier: MPL-2.0
import type { Posture, PersonaTone } from './types'

export type Rhythm = { min: number; max: number; chance: number }
export const companionModes = { quiet: '安静', natural: '自然', lively: '活泼', clingy: '黏人', custom: '自定义' } as const
export type CompanionMode = keyof typeof companionModes
export type CompanionshipPreferences = {
  mode: CompanionMode
  speech: Rhythm
  expression: Rhythm
  action: Rhythm
  hourlyLines: number
  duration: number
  invitations: boolean
  inviteChance: number
  followChance: number
  postureChance: number
  actionLineChance: number
  sceneChance: number
}
export type CompanionInvitation = { label: string; respond: (accept: boolean) => void }
export type CompanionMessage = { text: string; duration: number; invite?: CompanionInvitation; localOnly?: boolean; manual?: boolean }
export type CompanionshipContext = {
  life?: import('./life-cue').LifeCue
  // Visible bubble only. Animation does not receive the words or a transcript.
  speech?: { serial: number; kind: string; seconds: number; length: number }
  preferences: CompanionshipPreferences
  posture?: Posture // No visible chair in the cropped view.
  // When the shared online clock owns idle timing, only its declined slots
  // may start a local thought or invitation.
  localTurn?: number
  ownBubble: boolean
  muted: boolean
  userTitle: string
  tone: PersonaTone
  /** 只读场景标记：仅用于本地陪伴挑选贴合当下场景的台词 */
  asahiVisible?: boolean
  furniture?: string | null
}

function rhythm(min: number, max: number, chance = 100): Rhythm { return { min, max, chance } }

export const companionPresets: Record<Exclude<CompanionMode, 'custom'>, CompanionshipPreferences> = {
  quiet: {
    mode: 'quiet', speech: rhythm(1200, 2100, 55), expression: rhythm(180, 360, 60), action: rhythm(300, 600, 50),
    hourlyLines: 2, duration: 5, invitations: false, inviteChance: 10, followChance: 0,
    postureChance: 15, actionLineChance: 5, sceneChance: 35,
  },
  natural: {
    mode: 'natural', speech: rhythm(600, 1200), expression: rhythm(65, 105), action: rhythm(120, 180),
    hourlyLines: 4, duration: 7, invitations: true, inviteChance: 15, followChance: 15,
    postureChance: 65, actionLineChance: 20, sceneChance: 100,
  },
  lively: {
    mode: 'lively', speech: rhythm(90, 240), expression: rhythm(20, 50), action: rhythm(45, 110),
    hourlyLines: 20, duration: 7, invitations: true, inviteChance: 20, followChance: 30,
    postureChance: 85, actionLineChance: 35, sceneChance: 100,
  },
  clingy: {
    mode: 'clingy', speech: rhythm(15, 45), expression: rhythm(8, 20), action: rhythm(30, 90),
    hourlyLines: -1, duration: 8, invitations: true, inviteChance: 24, followChance: 48,
    postureChance: 100, actionLineChance: 65, sceneChance: 100,
  },
}
export const defaultCompanionship = companionPresets.natural

// A profile from before the new panel retains explicit silences and custom
// intervals. Do not alter the legacy settings or individual feature switches.
type Legacy = { activity?: string; idleChatterMinutes?: number; idleChatterHourlyLimit?: number }
export function normalizeCompanionship(raw?: Partial<CompanionshipPreferences>, old?: Legacy): CompanionshipPreferences {
  const legacy = old?.activity === 'quiet' || old?.activity === 'lively' ? old.activity : 'natural'
  const mode = raw?.mode && Object.hasOwn(companionModes, raw.mode) ? raw.mode : legacy
  const base = companionPresets[mode === 'custom' ? 'natural' : mode]
  const bounded = (n: unknown, lo: number, hi: number, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback
  const range = (key: 'speech' | 'expression' | 'action') => {
    const a = bounded(raw?.[key]?.min, 1, 86400, base[key].min)
    const b = bounded(raw?.[key]?.max, 1, 86400, base[key].max)
    return rhythm(Math.min(a, b), Math.max(a, b), bounded(raw?.[key]?.chance, 0, 100, base[key].chance))
  }
  const next: CompanionshipPreferences = {
    mode, speech: range('speech'), expression: range('expression'), action: range('action'),
    duration: bounded(raw?.duration, 2, 30, base.duration),
    hourlyLines: raw?.hourlyLines === -1 ? -1 : bounded(raw?.hourlyLines, 0, 3600, base.hourlyLines),
    invitations: typeof raw?.invitations === 'boolean' ? raw.invitations : base.invitations,
    inviteChance: bounded(raw?.inviteChance, 0, 100, base.inviteChance),
    followChance: bounded(raw?.followChance, 0, 100, base.followChance),
    postureChance: bounded(raw?.postureChance, 0, 100, base.postureChance),
    actionLineChance: bounded(raw?.actionLineChance, 0, 100, base.actionLineChance),
    sceneChance: bounded(raw?.sceneChance, 0, 100, base.sceneChance),
  }
  if (!raw && old) {
    const minutes = old.idleChatterMinutes
    if (minutes !== undefined && minutes !== 15) {
      const seconds = bounded(minutes * 60, 1, 86400, 900)
      next.speech = rhythm(seconds, seconds, minutes > 0 ? 100 : 0)
      next.mode = 'custom'
    }
    if (minutes === 0 || old.idleChatterHourlyLimit === 0) next.hourlyLines = 0
    else if (old.idleChatterHourlyLimit !== 4)
      next.hourlyLines = bounded(old.idleChatterHourlyLimit, 0, 3600, base.hourlyLines)
  }
  return next
}
