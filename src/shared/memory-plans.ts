// SPDX-License-Identifier: MPL-2.0
import { memoryAccess, memorySources, normalizeMemoryPolicy, type MemorySource } from './memory-policy';
import type { LunaSettings } from './types';

export const plans = ['不留记忆','本机留存','记住日常','记住更多'] as const;
export type Plan = typeof plans[number];
const daily: MemorySource[] = ['chat','manual','time','touch','activity'];
const more: MemorySource[] = [...daily,'work','agyWork','music','game','video'];
export function daysFor(id: MemorySource, level:number) {
  if (id==='manual') return [365,3650,36500][level];
  if (id==='workBrief'||id==='agyBrief'||id==='schedule') return [7,30,90][level];
  if (id==='chat'||id==='activity') return [90,365,3650][level];
  if (id==='music'||id==='game'||id==='video') return [90,365,730][level];
  return [30,180,365][level];
}
export function memoryPlan(s:LunaSettings, plan:Plan):LunaSettings {
  const policy=normalizeMemoryPolicy(s.memoryPolicy);
  for (const id of memorySources) {
    const keep = plan!=='不留记忆' && (plan==='记住更多'?more:daily).includes(id);
    const before=policy[id];
    policy[id]={ perceive:keep, remember:keep,
      days:keep&&!before.remember?daysFor(id,1):before.days,
      share:keep&&plan!=='本机留存'?before.share:[] };
  }
  return {...s,memoryPolicy:policy};
}
// Only list inputs that can currently produce new experiences. Older saved
// activities can still be read when the timer is off.
export function canCollect(s:LunaSettings,id:MemorySource) {
  return memoryAccess(s,id).remember && (id!=='activity'||s.watchers.focusEnabled) &&
    (id!=='game'||s.entertainment.games.length>0);
}
export function reductions(saved:LunaSettings,draft:LunaSettings) {
  return memorySources.filter(id=>{
    const before=memoryAccess(saved,id), after=memoryAccess(draft,id);
    return (before.remember && !after.remember) || after.days<before.days;
  });
}
