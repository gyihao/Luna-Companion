// SPDX-License-Identifier: MPL-2.0
import { mayShareMemory, memorySources } from '../../shared/memory-policy';
import type { LunaSettings } from '../../shared/types';
import type { MemoryRecord, SharedMemory } from './index';

function requestedDay(text: string, now: number) {
  const when = text.match(/今天|昨天|前天/)?.[0];
  if (!when) return;
  const local = new Date(now);
  local.setDate(local.getDate() - (when === '昨天' ? 1 : when === '前天' ? 2 : 0));
  return new Date(local.getTime() - local.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

// Bound both the number of literal search terms and the rows returned by SQLite.
// Chinese pairs tolerate “学校手续” vs “去学校办理手续” without matching a lone 了/我.
function keywords(text: string) {
  const clean = text.replace(/今天|昨天|前天|请问|还记得|记得|记忆|回忆|说过|说了|说的|聊过|聊了|聊的|提到|谈到|什么|怎么[样办]?|我们|你们|那个|这个|那件|事情|之前|以前|关于|喜欢|最近|[的了吗呢呀啊吧我你她]/g, ' ');
  const terms = new Set<string>();
  const action = text.match(/(?:我|朝日)(?:最|更|很|平时)?(?:喜欢|偏爱|爱)([喝吃听看读玩])什么/)?.[1];
  if (action) {
    terms.add('爱' + action);
    terms.add('喜欢' + action);
  }
  for (const word of clean.match(/[a-z]{3,}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu) ?? []) {
    if (/^[a-z]/.test(word)) terms.add(word);
    else {
      const letters = [...word];
      for (let i = 1; i < letters.length; i++) terms.add(letters[i - 1] + letters[i]);
    }
  }
  return [...terms].slice(0, 16);
}

// Only the caller's saved primary is eligible. Never use manageList here.
// A linked result may be newer than the day on which the plan was discussed.
export function recall(memory: SharedMemory, settings: LunaSettings, question: string,
                       use: 'chat' | 'remarks', now: number): MemoryRecord[] {
  if ((use !== 'chat' && use !== 'remarks') || !Number.isSafeInteger(now) || typeof question !== 'string') return [];
  const text = question.slice(0, 512).normalize('NFKC').toLowerCase();
  if (/不要记|不许记|别记|不要提|别提|忘掉|不要回忆/.test(text)) return [];
  const day = requestedDay(text, now);
  const terms = keywords(text);
  const broad = !terms.length;
  if (broad && !(use === 'chat' && day && /(?:说|聊|谈|提).{0,4}什么/.test(text))) return [];
  const allowed = (row: MemoryRecord) => row.at <= now && now < row.expires &&
    !(row.muted && (use === 'remarks' || broad)) &&
    !(broad && /医|病|症|药|诊|伤|钱|工资|收入|债|存款|地址|住址|身份|证件|护照|我叫|我姓|姓名|电话|微信|联系方式|家人|家庭|恋爱|分手|婚|怀孕|去世|关系|宗教|政治|隐私|秘密/.test(row.summary));
  const ranked: { row: MemoryRecord; hits: string[] }[] = [];
  for (const source of memorySources) {
    if (broad && source !== 'chat' && source !== 'manual') continue;
    if (!mayShareMemory(settings, source, use, 'primary')) continue;
    for (const row of memory.search({ source, day, terms: broad ? undefined : terms, limit: 32 })) {
      if (!allowed(row)) continue;
      const body = (row.summary + ' ' + (row.entity ?? '')).normalize('NFKC').toLowerCase();
      const hits = terms.filter(term => body.includes(term));
      if (broad || hits.length) ranked.push({ row, hits });
    }
  }
  ranked.sort((a, b) => b.hits.length - a.hits.length ||
    Number(!!b.row.corrected) - Number(!!a.row.corrected) || b.row.at - a.row.at);

  const limit = use === 'chat' ? 3 : 2;
  const selected = new Map<string, MemoryRecord>();
  const matched = new Set<string>();
  for (const { row, hits } of ranked) {
    if (selected.has(row.id) || (!broad && hits.every(term => matched.has(term)))) continue;
    const source = row.source;
    const plan = row.kind === 'result' && row.relatedId
      ? memory.search({ source, id: row.relatedId, kind: 'plan', limit: 1 })[0]
      : row.kind === 'plan' ? row : undefined;
    if (row.kind === 'result' && !plan) continue;
    const topic = plan ? [plan] : [row];
    if (plan) {
      const [result] = memory.search({ source, relatedId: plan.id, kind: 'result', limit: 1 });
      if (result) topic.push(result);
    }
    if (!topic.every(allowed) || selected.size + topic.length > limit) continue;
    for (const item of topic) selected.set(item.id, item);
    for (const term of hits) matched.add(term);
    if (broad || selected.size === limit) break;
  }
  return [...selected.values()].sort((a, b) => a.at - b.at);
}
