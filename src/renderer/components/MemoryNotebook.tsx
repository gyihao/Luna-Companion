// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import type { MemoryAction, MemoryView } from '../../shared/memory-actions';
import { writingPaused } from '../../shared/pauses';
import { memoryAccess } from '../../shared/memory-policy';
import type { LunaSettings } from '../../shared/types';
import { sourceNames } from './PhaseThreeSettings';

const kindNames: Record<string, string> = {
  statement: '陈述', event: '事件', habit: '习惯', plan: '计划', result: '结果',
  inference: '推测', hypothesis: '假设', roleplay: '扮演', feeling: '感受', wish: '愿望',
};

// This view owns the only copy in the renderer. Closing it or leaving the
// settings page unmounts the content even if a local read is still pending.
export function MemoryNotebook({ settings, draft }: { settings: LunaSettings; draft: LunaSettings }) {
  const manual = !writingPaused(settings) && !writingPaused(draft) && memoryAccess(settings, 'manual').remember && memoryAccess(draft, 'manual').remember;
  const [rows, display] = useState<MemoryView[]>();
  const session = useRef(0);
  const current = session.current;
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => window.luna.onQuietChanged(snapshot => {
    if (!snapshot.locked && !snapshot.suspended) return;
    session.current++;
    display(undefined);
    setLoading(false);
  }), []);
  async function load() {
    // An idle lock need not trigger a render, so capture at click time.
    const requested = session.current;
    setLoading(true);
    setFailed(false);
    try {
      const next = await window.luna.memories({ type: 'list' });
      if (session.current === requested) display(next);
    } catch { if (session.current === requested) setFailed(true); }
    finally { if (session.current === requested) setLoading(false); }
  }
  return <section className="luna-memory-notebook luna-remark-settings">
    <div className="luna-subcard">
      <div className="luna-status-row">
        <strong className="luna-label">她记得的事</strong>
        <button type="button" className="luna-mini-link-btn" disabled={loading}
          onClick={rows ? () => { session.current++; display(undefined); } : load}>
          {loading ? '正在读取…' : rows ? '收起' : '查看本机记忆'}
        </button>
      </div>
      {failed && <span role="alert" className="luna-hint">暂时无法读取本机记忆，原记录未更改。</span>}
      {rows && <Entries rows={rows} display={next => { if (session.current === current) display(next); }} manual={manual} />}
    </div>
  </section>;
}

type Edit = { type: 'correct' | 'forget'; id: string } | { type: 'clear' };
function Entries({ rows, display, manual }: { rows: MemoryView[]; display: (next: MemoryView[]) => void; manual: boolean }) {
  const [editing, edit] = useState<Edit>();
  const [correction, correct] = useState('');
  const [kind, setKind] = useState<'statement' | 'plan'>('statement');
  const [summary, setSummary] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  async function apply(action: MemoryAction) {
    if (busy) return;
    wait(true);
    report('');
    try {
      display(await window.luna.memories(action));
      setOffset(action.type === 'list' ? action.offset ?? 0 : 0);
      edit(undefined);
      correct('');
      if (action.type === 'add') setSummary('');
    } catch {
      report(action.type === 'add' || action.type === 'correct'
        ? '未能保存，请检查来源授权和内容，避免填写凭据、代码或路径。'
        : '未能完成，请刷新本机记忆后重试。');
    } finally { wait(false); }
  }
  const button = (label: string, run: () => void, blocked = false) =>
    <button className="luna-mini-link-btn" type="button" onClick={run} disabled={busy || blocked}>{label}</button>;
  const cancel = () => { edit(undefined); correct(''); report(''); };
  const toolbar = <div className="luna-status-row">
    <span className="luna-hint">更改立即生效。纠正或遗忘会清除由此产生的后续记忆和相关手账篇章，聊天原文仍保留。</span>
    {button('刷新', () => apply({ type: 'list', offset }))}
  </div>;
  return <>
    {toolbar}
    {manual ? <div className="luna-memory-add">
      <select className="luna-input" aria-label="补充类型" value={kind}
        onChange={e => setKind(e.target.value === 'plan' ? 'plan' : 'statement')}>
        <option value="statement">陈述</option><option value="plan">计划</option>
      </select>
      <input className="luna-input" aria-label="补充记忆" placeholder="想让露娜记住的事，最多 96 字"
        maxLength={96} disabled={busy} value={summary} onChange={e => setSummary(e.target.value)} />
      {button('记下来', () => apply({ type: 'add', kind, summary: summary.trim() }), !summary.trim() || !!editing)}
    </div> : <span className="luna-hint">要添加一条记忆，请在下方「手动补充」勾选「允许感知」和「长期记住」，保存后再回来。</span>}
    {error && <span role="alert" className="luna-hint">{error}</span>}
    {!rows.length && <span className="luna-hint">{offset ? '已经到最早的记忆了。' : '还没有可以查看的记忆。'}</span>}
    <div className="luna-memory-list">
      {rows.map(row => {
        const active = editing && 'id' in editing && editing.id === row.id && editing.type;
        return <article key={row.id}>
          <div className="luna-hint">{row.day} · {sourceNames[row.source]} · {kindNames[row.kind] ?? '记录'}
            {row.corrected && ' · 已纠正'}{row.muted && ' · 不主动提'}</div>
          <p>{row.summary}</p>
          {active === 'correct' && <input className="luna-input" aria-label="纠正内容" value={correction}
            disabled={busy} maxLength={96} onChange={e => correct(e.target.value)} />}
          <div className="luna-remark-numbers">
            {active ? <>
              {active === 'forget'
                ? button('确认遗忘', () => apply({ type: 'forget', id: row.id }))
                : button('保存纠正', () => apply({ type: 'correct', id: row.id, summary: correction.trim() }),
                  !correction.trim() || correction.trim() === row.summary)}
              {button('取消', cancel)}
            </> : <>
              {button('纠正', () => { correct(row.summary); edit({ type: 'correct', id: row.id }); }, !!editing)}
              {button(row.muted ? '允许主动提起' : '以后不主动提',
                () => apply({ type: 'mute', id: row.id, muted: !row.muted }), !!editing)}
              {button('遗忘', () => edit({ type: 'forget', id: row.id }), !!editing)}
            </>}
          </div>
        </article>;
      })}
    </div>
    {(offset > 0 || rows.length === 200) && <div className="luna-remark-numbers">
      {button('较新', () => apply({ type: 'list', offset: offset - 200 }), !!editing || !offset)}
      <span className="luna-hint">第 {1 + offset / 200} 页</span>
      {button('更早', () => apply({ type: 'list', offset: offset + 200 }), !!editing || rows.length < 200)}
    </div>}
    {editing?.type === 'clear' ? <div className="luna-remark-numbers">
      <span className="luna-hint">全部共同记忆、扉页和整本手账将从本机删除，无法撤销。</span>
      {button('确认清空全部', () => apply({ type: 'clear' }))}
      {button('取消', cancel)}
    </div> : <div>{button('清空全部共同记忆', () => edit({ type: 'clear' }), !!editing)}</div>}
  </>;
}
