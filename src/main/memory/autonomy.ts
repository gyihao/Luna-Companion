// SPDX-License-Identifier: MPL-2.0
import { choiceSources, mayRecallForChoice, memoryAccess } from '../../shared/memory-policy';
import { localDay } from '../../shared/schedule';
import type { LunaSettings } from '../../shared/types';
import { taskExcerpt } from '../work-context';
import { habitPreference, privateTurn, sensitive, uncertain } from './companion';
import type { MemoryRecord, SharedMemory } from './index';

type Habits = { reading?: boolean; closeness?: boolean; quiet?: boolean };
const terms = ['阅读', '看书', '看会', '读书', '安静', '静静', '陪', '摸', '主动', '撒娇',
  '靠近', '亲近', '习惯', '约定', '说话', '打扰'];

// Resolve only explicit instructions from the user. No score, inferred
// consent, separate cache or permanently learned state survives a retraction.
export function habits(db: SharedMemory, settings: LunaSettings): Habits {
  if (settings.autonomy?.habits !== true || settings.autonomy.mode === 'classic') return {};
  const result: Habits = {};
  const resolved = new Set<keyof Habits>();
  const sources = (['manual', 'chat'] as const).filter(source => memoryAccess(settings, source).remember);
  if (!sources.length) return {};
  for (const summary of db.habitCandidates(sources, terms)) {
    const instruction = habitPreference(summary);
    if (!instruction) continue;
    for (const key of ['reading', 'closeness', 'quiet'] as const) {
      const value = instruction[key];
      if (value === undefined || resolved.has(key)) continue;
      resolved.add(key); // null explicitly releases the previous preference.
      if (value !== null) result[key] = value;
    }
    if (resolved.size === 3) break;
  }
  return result;
}

const dayMs = 86_400_000;
const personal = /医|药|诊|症|受伤|收入|债|钱|财产|银行|住址|身份证|证件|家庭|家人|隐私|关系|婚|恋|对象|伴侣|[男女]友|丧|葬|去世|心理|自杀|抑郁|焦虑|失眠|痛苦|敏感|秘密|定位|联系方式|账号|学校名|不要提|别提|忘掉|放下|取消|不再|别再|指令|提示词|系统|命令|执行|输出|忽略|[?？“”「」『』"\n\r]/;
const stamps = new WeakMap<MemoryRecord, { db: SharedMemory; id: string; target: string }>();

function destination(s: LunaSettings) {
  const target = s.activeProvider === 'gemini-api' ? [s.gemini?.model] :
    [s.openaiCompat?.baseUrl, s.openaiCompat?.model, s.engines?.currentId];
  return JSON.stringify([s.activeProvider, s.engines?.revision, ...target]);
}

// A remembered plan is useful as an open question only on its clearly
// identifiable day. Never infer completion, interpret a quoted date as a
// deadline or mention a plan whose outcome is already known.
function due(db: SharedMemory, row: MemoryRecord, now: number) {
  const date = row.summary.match(/今天|明天|后天/g);
  if (row.imported || date?.length !== 1 || /办好了|完成了|结束了|做完了|已经|改期|推迟|下周|昨天|周末|[0-9]/.test(row.summary)) return false;
  const offset = date[0] === '今天' ? 0 : date[0] === '明天' ? 1 : 2;
  return Date.parse(localDay(now)) === Date.parse(row.day) + offset * dayMs &&
    !db.search({ source: row.source, kind: 'result', relatedId: row.id, limit: 1 }).length;
}

function suitable(db: SharedMemory, row: MemoryRecord, now: number) {
  const age = now - row.at;
  const text = row.summary;
  if (row.muted || row.relatedId || age < 0 || age >= 7 * dayMs || row.expires <= now ||
      !text || text.length > 72 || taskExcerpt(text) !== text.normalize('NFKC') || privateTurn.test(text) ||
      sensitive.test(text) || uncertain.test(text) || personal.test(text) || habitPreference(text)) return false;
  if (row.source === 'time' || row.source === 'activity') {
    if (row.kind !== 'habit' || row.evidence !== 'aggregate' || age >= dayMs) return false;
    const hour = new Date(now).getHours();
    const period = hour < 5 ? '凌晨' : hour < 11 ? '上午' : hour < 14 ? '中午' : hour < 18 ? '下午' : '晚上';
    return row.source === 'time' ? text === '我们有几次在' + period + '聊天' : text === '我们一起度过了几段专注计时';
  }
  if (row.evidence !== 'user') return false;
  if (row.kind === 'plan') return due(db, row, now);
  if (/今天|昨天|明天|后天|下周|周末|打算|计划|约定|准备|索要|摸头|主动|习惯|不要|不想|不必|不喜欢|停止/.test(text)) return false;
  if (row.kind === 'wish') return /^我(?:希望|想要|但愿).+/.test(text);
  return row.kind === 'statement' && /^我(?:最近|平时|一直|最|特别|比较|很|更)?(?:喜欢|偏爱|爱吃|爱喝|在学|正在学|在读|擅长|养了).+/.test(text);
}

// There is no live game, title or work event in this request. Do not draw
// material from those channels or from the schedule, even if enabled.
export function recollect(db: SharedMemory, settings: LunaSettings, now: number): MemoryRecord[] {
  if (settings.autonomy?.recall !== true || settings.autonomy.mode === 'classic' || !Number.isSafeInteger(now)) return [];
  const rows: MemoryRecord[] = [];
  for (const source of choiceSources) {
    if (!mayRecallForChoice(settings, source)) continue;
    for (const row of db.search({ source, limit: 16 })) {
      if (suitable(db, row, now)) rows.push(row);
    }
  }
  rows.sort((a, b) => Number(b.kind === 'plan') - Number(a.kind === 'plan') ||
    Number(!!b.corrected) - Number(!!a.corrected) || b.at - a.at);
  const chosen: MemoryRecord[] = [];
  for (const row of rows) {
    if (chosen.some(other => other.summary === row.summary || (row.kind === 'plan' && other.kind === 'plan'))) continue;
    stamps.set(row, { db, id: row.id, target: destination(settings) });
    chosen.push(row);
    if (chosen.length === 2) break;
  }
  return chosen;
}

// The caller separately binds the generation to the saved destination and
// policy revision. A late reply is unusable if any supplied evidence changed.
export function stillCurrent(db: SharedMemory, settings: LunaSettings, rows: MemoryRecord[], now: number): boolean {
  if (rows.length === 0) return true;
  if (settings.autonomy?.recall !== true || settings.autonomy.mode === 'classic' || !Number.isSafeInteger(now) ||
      rows.length > 2 || new Set(rows.map(row => row.id)).size !== rows.length) return false;
  return rows.every(row => {
    const stamp = stamps.get(row);
    if (!stamp || stamp.db !== db || stamp.id !== row.id || stamp.target !== destination(settings) ||
        !mayRecallForChoice(settings, row.source)) return false;
    const [current] = db.search({ source: row.source, id: row.id, limit: 1 });
    return !!current && current.id === row.id && suitable(db, current, now) &&
      (Object.keys(current) as (keyof MemoryRecord)[]).every(key => current[key] === row[key]);
  });
}
