// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings as Settings } from './types';
import { normalizeAutonomy, type AutonomyPreferences } from './autonomy';
import { normalizeCompanionship } from './companionship';
import { normalizeLifeIntervals } from './life-intervals';
import { normalizeRemarks } from './remarks';

export const names = { quiet: '安静相伴', natural: '自然日常', lively: '朝夕相伴', clingy: '形影不离' };
export type Style = keyof typeof names;
export const styles = Object.keys(names) as Style[];
export const speaking = {
  quiet: [600, 1200, 4], natural: [240, 480, 10], lively: [90, 180, 24], clingy: [30, 90, 48],
} as const;
export const frequencies = { quiet: '偶尔', natural: '自然', lively: '经常', clingy: '频繁' };
export function frequency(s: Settings) {
  const r = s.remarks;
  return styles.find(k => {
    const [min,max,n] = speaking[k];
    return r.minSeconds === min && r.maxSeconds === max && r.hourly === n;
  });
}
export function setFrequency(s: Settings, key: Style | 'off'): Settings {
  const [minSeconds,maxSeconds,hourly] = key === 'off' ? [] : speaking[key];
  return { ...s, guide: { ...s.guide, silent: key === 'off' },
    remarks: key === 'off' ? s.remarks : { ...s.remarks, minSeconds: minSeconds!, maxSeconds: maxSeconds!, hourly: hourly! } };
}
const presets = {
  quiet: [90,180,240,420,7,5,0,10,20,360,600],
  natural: [45,90,120,240,9,15,15,20,50,240,360],
  lively: [20,50,60,120,10,25,20,35,65,180,300],
  clingy: [10,25,35,75,12,40,35,55,85,120,240],
};
export function motionPreset(mode: Style) {
  const [a,b,c,d,,,inviteChance,actionLineChance,postureChance] = presets[mode];
  return { mode, expression: { min:a, max:b, chance:100 }, action:{ min:c, max:d, chance:100 },
    invitations: !!inviteChance, inviteChance, actionLineChance, postureChance };
}
export function preset(s: Settings, base: Style): Settings {
  const [,,,,duration,follow,,,,stretchSeconds,teaSeconds] = presets[base];
  const mode = base === 'quiet' || base === 'natural' ? 'smart' : 'autonomous';
  const next = setFrequency(s, base);
  return { ...next, guide: { ...next.guide, base, adaptive: true },
    autonomy: normalizeAutonomy({ ...s.autonomy, mode }),
    companionship: { ...s.companionship, ...motionPreset(base) },
    appearance: { ...s.appearance, stretchSeconds, teaSeconds },
    remarks: { ...next.remarks, duration, follow } };
}
// Apply only to a missing settings file. An existing file, even {}, keeps legacy defaults.
export function firstRun(s: Settings): Settings {
  const n = preset(s, 'natural');
  return { ...n, guide: { ...n.guide, welcome:true }, watchers:{ ...n.watchers, codexEnabled:false, antigravityEnabled:false },
    furniture: { ...n.furniture, enabled:true, arrival:true },
    remarks: { ...n.remarks, length: 'medium' },
    appearance: { ...n.appearance, framing:'full', fullScale:1.35, autoTea:true, autoStretch:true } };
}

interface Rhythm {
  mode: AutonomyPreferences['mode'];
  motion: Pick<Settings['companionship'], 'mode'|'action'|'expression'|'invitations'|'inviteChance'|'actionLineChance'|'postureChance'|'sceneChance'>;
  speech: Pick<Settings['remarks'], 'minSeconds'|'maxSeconds'|'hourly'|'duration'|'follow'>;
  life: ReturnType<typeof normalizeLifeIntervals>;
  adaptive: boolean;
  silent: boolean;
}
export interface Guide {
  base?: Style;
  welcome?: boolean;
  saved?: Rhythm;
  adaptive?: boolean;
  silent?: boolean;
  pauseAI?: boolean;
  pauseShare?: boolean;
  pauseMemory?: boolean;
  temporary?: boolean;
  workRate?: 'normal'|'often';
}
// Whitelist both input and output. Never persist the whole settings draft in a saved style.
function clean(r: Rhythm): Rhythm {
  const { mode, action, expression, invitations, inviteChance, actionLineChance, postureChance, sceneChance } = normalizeCompanionship(r.motion);
  const { minSeconds, maxSeconds, hourly, duration, follow } = normalizeRemarks(r.speech);
  return { mode: normalizeAutonomy({ mode:r.mode }).mode,
    motion: { mode, action, expression, invitations, inviteChance, actionLineChance, postureChance, sceneChance },
    speech: { minSeconds, maxSeconds, hourly, duration, follow }, life:normalizeLifeIntervals(r.life),
    adaptive:r.adaptive === true, silent:r.silent === true };
}
export function rhythm(s: Settings) {
  return clean({ mode:s.autonomy.mode, motion:s.companionship, speech:s.remarks, life:normalizeLifeIntervals(s.appearance),
    adaptive:!!s.guide?.adaptive, silent:!!s.guide?.silent });
}
export function restore(s: Settings, r: Rhythm): Settings {
  const t = clean(r);
  return { ...s, guide:{ ...s.guide, base:undefined, adaptive:t.adaptive, silent:t.silent },
    autonomy: normalizeAutonomy({ ...s.autonomy, mode:t.mode }), remarks:{ ...s.remarks,...t.speech },
    companionship:{ ...s.companionship,...t.motion }, appearance:{ ...s.appearance,...t.life } };
}
export function normalizeGuide(g?: Guide): Guide | undefined {
  if (!g) return;
  return { base: styles.find(k => k === g.base), welcome:g.welcome === true, saved:g.saved ? clean(g.saved) : undefined,
    adaptive:g.adaptive === true, silent:g.silent === true, workRate:g.workRate === 'often' ? 'often' : 'normal',
    pauseAI:g.pauseAI === true, pauseMemory:g.pauseMemory === true, pauseShare:g.pauseShare === true, temporary:g.temporary === true };
}
export function styleName(s: Settings) {
  const base = s.guide?.base;
  if (!base) return '自定义';
  return (JSON.stringify(rhythm(s)) === JSON.stringify(rhythm(preset(s,base))) ? '' : '自定义 · 基于') + names[base];
}
export function scenePace(s: Settings, scene: 'work'|'read'|'video'|'game'|'music'|'idle'|undefined) {
  const p = s.remarks;
  if (!s.guide?.adaptive || !scene || scene === 'music' || scene === 'idle') return p;
  const scale = scene === 'read' ? 8/3 : 2;
  const slow = (n:number) => Math.min(86400,Math.round(n*scale));
  return { ...p, minSeconds:slow(p.minSeconds), maxSeconds:slow(p.maxSeconds) };
}
