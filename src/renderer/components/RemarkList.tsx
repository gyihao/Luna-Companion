// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { CornerUpLeft, Trash2 } from 'lucide-react';
import { remarkKinds, type Remark } from '../../shared/remarks';
import { remarkTabs, remarkTopics, type RemarkScope } from '../../shared/remark-storage';

const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function RemarkList({ scope, reply }: { scope: RemarkScope; reply: (text: string) => void }) {
  const [list, setList] = useState<{ entries: Remark[]; saving: boolean }>();
  const title = remarkTabs[scope];
  const ai = scope === 'ai';
  const [error, setError] = useState('');
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    let revision = 0;
    function load() {
      const current = ++revision;
      void window.luna.getRemarks().then(next => {
        if (current !== revision) return;
        setList({ entries: next.entries.filter(entry => (entry.online === true) === ai),
          saving: ai ? next.savingAI : next.saving });
        setError('');
      }, error => {
        if (current !== revision) return;
        setList(undefined);
        setError(String(error).includes('原保留设置丢失')
          ? '旧记录已保护，请在「记忆、隐私与系统 → 吐槽记录」确认天数和条数后恢复。'
          : '暂时无法读取吐槽记录。');
      });
    }
    const off = window.luna.onRemarksChanged(load);
    load();
    return () => { revision++; off(); };
  }, [ai]);
  async function clear() {
    setClearing(true);
    try {
      // The change notification reloads the newest entries, including any
      // that arrived while the clear request was in flight.
      await window.luna.clearRemarks(scope);
    } catch { setError('暂时无法清空吐槽记录。'); }
    finally { setClearing(false); }
  }
  return <section className="luna-remark-list" aria-label={title}>
    <div className="luna-remark-summary">
      <span>{list ? (list.saving ? '仅在本机保存' : '已停止保存') + ' · ' + list.entries.length + ' 条' : ''}</span>
      <button type="button" className="luna-icon-btn" title={'清空' + title} aria-label={'清空' + title}
        onClick={clear} disabled={clearing || !list?.entries.length}>
        <Trash2 size={14} />
      </button>
    </div>
    <div className="luna-remark-scroll">
      {error && <p className="luna-empty-desc" role="alert">{error}</p>}
      {!error && list?.entries.length === 0 && <p className="luna-empty-desc">
        {list.saving ? '还没有' + title + '记录。' : '在「记忆、隐私与系统 → 吐槽记录」开启保存后，新的' + title + '会留在这里。'}
      </p>}
      {list?.entries.map((entry, i) => <article key={entry.time + '-' + i}>
        <div className="luna-remark-meta">
          <span>{entry.scene ? remarkTopics[entry.scene] : remarkKinds[entry.kind]}</span>
          <time dateTime={new Date(entry.time).toISOString()}>{date.format(entry.time)}</time>
          <button type="button" className="luna-chip-btn" onClick={() => reply(entry.text)}>
            <CornerUpLeft size={12} aria-hidden />接话
          </button>
        </div>
        <p>{entry.text}</p>
      </article>)}
    </div>
    <footer className="luna-remark-foot">点「接话」放进草稿，发送后才进入对话。</footer>
  </section>;
}
