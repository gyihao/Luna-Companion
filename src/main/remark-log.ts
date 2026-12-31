// SPDX-License-Identifier: MPL-2.0
import { isRemarkKind, privateRemark, type Remark, type RemarkInput } from '../shared/remarks';
import { remarkTopics, type RemarkScope } from '../shared/remark-storage';
import type { LunaStore } from './store';

type Records = Pick<LunaStore, 'readRemarks' | 'saveRemarks' | 'getSettings'> &
  Partial<Pick<LunaStore, 'remarkRetentionKnown'>>;
const day = 86_400_000;
const valid = (input: RemarkInput) => input && isRemarkKind(input.kind) &&
  typeof input.text === 'string' && input.text.trim().length > 0 && input.text.length <= 400 &&
  (input.online === undefined || typeof input.online === 'boolean');

// Keep the same newest-first file. Legacy entries without an online flag
// belong to the local tab. One channel can never evict the other.
export class RemarkLog {
  private expiry?: ReturnType<typeof setTimeout>;
  constructor(private readonly store: Records, private readonly changed: () => void,
              private readonly now = Date.now) {}

  private update(input?: RemarkInput, clear?: RemarkScope) {
    if (this.store.remarkRetentionKnown === false) throw Error('请先确认吐槽记录保留设置');
    const prefs = this.store.getSettings().remarks;
    const now = this.now();
    const raw = this.store.readRemarks();
    if (!Array.isArray(raw)) throw Error('无法读取吐槽记录');
    const room = { ai: prefs.limitAI, local: prefs.limit };
    const entries: Remark[] = [];
    let nextExpiry = Infinity;
    const keep = (item: Remark) => {
      if (!valid(item) || !Number.isSafeInteger(item.time) || item.time > now) return;
      const online = item.online === true;
      const scope = online ? 'ai' : 'local';
      const until = item.time + (online ? prefs.daysAI : prefs.days) * day;
      if (scope === clear || until <= now || room[scope] <= 0) return;
      room[scope]--;
      nextExpiry = Math.min(nextExpiry, until);
      const { text, time, kind, scene } = item;
      entries.push({ text, time, kind, online,
        ...(typeof scene === 'string' && Object.hasOwn(remarkTopics, scene) ? { scene } : {}) });
    };
    if (input) keep({ ...input, time: now });
    for (const item of raw) keep(item);
    if (input || entries.length !== raw.length) {
      this.store.saveRemarks(entries);
      this.changed();
    }
    clearTimeout(this.expiry);
    if (entries.length) {
      this.expiry = setTimeout(() => this.refresh(), Math.min(day, nextExpiry - now));
      this.expiry.unref();
    }
    return { entries, saving: prefs.save, savingAI: prefs.saveAI };
  }

  list() {
    if (this.store.remarkRetentionKnown === false)
      throw Error('原保留设置丢失，旧吐槽记录已暂停整理。请先在偏好设置中确认保留期限和条数并保存。');
    try { return this.update(); } catch { throw Error('暂时无法读取本机吐槽记录'); }
  }
  add(input: RemarkInput) {
    if (!valid(input)) return;
    const prefs = this.store.getSettings().remarks;
    if (input.online ? !prefs.saveAI : !prefs.save) return;
    const work = input.kind === 'work' || input.scene === 'work';
    if (work && input.online && !prefs.saveWorkAI) return;
    const media = (!work && input.sensitive) || privateRemark(input);
    if (media && !(input.online ? prefs.saveMediaAI : prefs.saveMedia)) return;
    try { this.update(input); } catch { /* Optional storage never interrupts the pet. */ }
  }
  refresh() {
    try { this.update(); } catch { /* Never overwrite a damaged file. */ }
  }
  clear(scope: RemarkScope) {
    if (scope !== 'local' && scope !== 'ai') throw Error('请指定要清空的吐槽栏');
    try { this.update(undefined, scope); } catch { throw Error('暂时无法清空吐槽记录'); }
  }
  dispose() { clearTimeout(this.expiry); }
}
