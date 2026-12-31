// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Feather, Heart, Star, Trash2 } from 'lucide-react';
import { localDay } from '../../../shared/schedule';
import type { JournalEntry, JournalView } from '../../../shared/journal';
import { getAsahiUiAssets } from '../../asahi-ui';
import { sourceNames } from '../PhaseThreeSettings';
import type { JournalTask } from './Journal';

const filters = ['全部', '我的珍藏', '露娜珍藏'] as const;
type Props = JournalTask & {
  view: JournalView; day: string; choose(day: string): void; write(): void; offset: number;
};

function Leaf({ busy, apply, entry, setDirty }: JournalTask & { entry: JournalEntry }) {
  const [editing, edit] = useState(false);
  const [note, setNote] = useState(entry.note);
  const [deleting, confirm] = useState(false);
  const { id, favorite, lunaFavorite } = entry;
  const dirty = editing && note !== entry.note;
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  const asahi = getAsahiUiAssets();
  return <>
    <div className="journal-script">
      <h3>{entry.title || (entry.mode === 'essay' ? '随笔' : '日记')}</h3>
      {entry.body.split(/\r?\n/).map((line, i) => <p key={i}>{line.trim() || '　'}</p>)}
      <div className="journal-sign"><Feather size={17} />露娜</div>
      {entry.note && !editing && <div className="journal-note">
        {asahi.bust && <img src={asahi.bust} alt="小朝日" className="journal-asahi-bust" />}
        <div><b>我的批注　</b>{entry.note}</div>
      </div>}
    </div>
    {editing && <textarea aria-label="我的批注" maxLength={200} rows={3} placeholder="写下批注，仅留在这里。清空并保存可移除批注。"
      value={note} onChange={e => setNote(e.target.value)} disabled={busy} />}
    <small>取材于 {entry.sources.map(s => sourceNames[s]).join('、') || '共同记忆'}{entry.imported && ' · 含补录往事'}</small>
    <div className="journal-row">
      {deleting ? <>
        <span>删除这篇和批注？不会自动重写。</span>
        <button type="button" disabled={busy} onClick={() => confirm(false)}>取消</button>
        <button type="button" className="journal-primary" disabled={busy}
          onClick={() => void apply({ type: 'delete', id })}>确认删除</button>
      </> : editing ? <>
        <button type="button" disabled={busy} onClick={() => edit(false)}>取消</button>
        <button type="button" className="journal-primary" disabled={busy}
          onClick={() => void apply({ type: 'note', id, value: note.trim() }).then(next => { if (next?.entries.some(row => row.id === id && row.note === note.trim())) edit(false); })}>保存批注</button>
      </> : <>
        <button type="button" aria-pressed={favorite} disabled={busy} onClick={() => void apply({ type: 'favorite', id, value: !favorite })}>
          <Star size={14} fill={favorite ? 'currentColor' : 'none'} />{favorite ? '已珍藏' : '珍藏'}</button>
        {lunaFavorite && <span className="journal-heart"><Heart size={14} fill="currentColor" />露娜珍藏</span>}
        <button type="button" disabled={busy} onClick={() => { setNote(entry.note); edit(true); }}>
          <Feather size={14} />{entry.note ? '改批注' : '批注'}</button>
        <button type="button" aria-label="删除这篇" disabled={busy} onClick={() => confirm(true)}><Trash2 size={14} /></button>
      </>}
    </div>
  </>;
}

export function Reader({ view, day, choose, write, offset, busy, apply, setDirty }: Props) {
  const [id, mark] = useState('');
  const [filter, setFilter] = useState<typeof filters[number]>('全部');
  const rows = view.entries.filter(e => filter === '全部' || (filter === '我的珍藏' ? e.favorite : e.lunaFavorite));
  const current = rows.find(e => e.day === day && e.id === id) ?? rows.find(e => e.day === day);
  const today = localDay(Date.now());
  const date = new Date(day + 'T12:00:00');
  const y = date.getFullYear(), m = date.getMonth();
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const count = new Date(y, m + 1, 0).getDate();
  const older = rows.find(e => e.day < day);
  const newer = rows.filter(e => e.day > day).at(-1);
  const index = current && rows.indexOf(current);
  function turn(entry?: JournalEntry) {
    if (!entry) return;
    mark(entry.id);
    choose(entry.day);
  }
  const before = index == null ? older : rows[index + 1];
  const after = index == null ? newer : rows[index - 1];
  const anniversary = view.front?.dates.find(item => item.day === day)?.label ??
    (view.front?.met === day ? '相识日' : '');
  return <>
    <aside className="journal-page journal-calendar">
      <div className="journal-paint" />
      <div className="journal-row">
        <button type="button" aria-label="上一月" disabled={day <= '1970-01-31'}
          onClick={() => choose(localDay(new Date(y, m - 1, 1).getTime()))}><ChevronLeft size={15} /></button>
        <strong>{y} 年　{m + 1} 月</strong>
        <button type="button" aria-label="下一月" disabled={day.slice(0, 7) >= today.slice(0, 7)}
          onClick={() => choose(localDay(new Date(y, m + 1, 1).getTime()))}><ChevronRight size={15} /></button>
      </div>
      <div className="journal-days">
        {'一二三四五六日'.split('').map(d => <b key={d}>{d}</b>)}
        {Array.from({ length: count }, (_, i) => {
          const value = localDay(new Date(y, m, i + 1).getTime());
          const titles = rows.filter(e => e.day === value).map(e => e.title || (e.mode === 'essay' ? '随笔' : '日记'));
          const important = view.front?.dates.find(item => item.day === value)?.label ??
            (view.front?.met === value ? '相识日' : '');
          return <button type="button" key={value} aria-label={value} title={[important, ...titles].filter(Boolean).join(' · ')}
            style={i === 0 ? { gridColumnStart: first + 1 } : undefined}
            data-marked={!!titles.length} data-date={!!important} aria-pressed={day === value} disabled={value > today}
            onClick={() => choose(value)}>{i + 1}</button>;
        })}
      </div>
      <div className="journal-row">
        {filters.map(key => <button type="button" key={key} aria-pressed={key === filter} onClick={() => {
          setFilter(key);
          turn(view.entries.find(e => key === '全部' || (key === '我的珍藏' ? e.favorite : e.lunaFavorite)));
        }}>{key}</button>)}
      </div>
      <div className="journal-row">
        <small>本册 {rows.length} 篇</small>
        {offset > 0 && <button type="button" disabled={busy} onClick={() => void apply({ type: 'open', offset: offset - 100 })}>新一册</button>}
        {view.entries.length >= 100 && <button type="button" disabled={busy}
          onClick={() => void apply({ type: 'open', offset: offset + 100 })}>旧一册</button>}
        <button type="button" onClick={() => choose(today)}>今天</button>
      </div>
      {!!view.milestones?.length && <div className="journal-milestones">
        <h4>成长里程碑</h4>
        <ul>
          {view.milestones.slice(0, 6).map(item => <li key={item.id}>
            <span>✦ {item.title}</span>
            <small>{item.day} · {item.detail}</small>
          </li>)}
        </ul>
      </div>}
    </aside>
    <article className="journal-page journal-leaf">
      <div className="journal-row journal-date">
        <span>{day.replaceAll('-', ' . ')}　{current ? current.mode === 'essay' ? '随笔' : '日记' : '留白'}</span>
        <button type="button" aria-label="较早一篇" disabled={!before || busy} onClick={() => turn(before)}><ChevronLeft size={15} /></button>
        {index != null && <small>{rows.length - index} / {rows.length}</small>}
        <button type="button" aria-label="较新一篇" disabled={!after || busy} onClick={() => turn(after)}><ChevronRight size={15} /></button>
      </div>
      {anniversary && <small>✦　{anniversary}</small>}
      {current ? <Leaf key={current.id} entry={current} apply={apply} busy={busy} setDirty={setDirty} /> :
        <div className="journal-blank">
          <Feather size={33} />
          {filter === '全部' ? '这一天，还没有落笔。' : '这一天没有珍藏的篇章。'}
          <button type="button" onClick={write} disabled={busy}>落笔选项</button>
        </div>}
    </article>
  </>;
}
