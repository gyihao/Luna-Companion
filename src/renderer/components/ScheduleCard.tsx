// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  dayTime, localDay, localTime, snoozeMinutes, titleLimit,
  type ScheduleCommand, type ScheduleDraft, type ScheduleRow, type ScheduleView,
} from '../../shared/schedule';

const repeats = {
  once: '仅一次',
  daily: '每天',
  weekdays: '周一至周五',
  weekends: '周末',
  weekly: '每周',
  monthly: '每月',
};
const readFailed = '日程同步失败，请重试。';
const sectionNames = ['到点待处理', '今天', '接下来', '已完成'];
const stamp = (at: number, today: string) =>
  (localDay(at) === today ? '今天' : localDay(at)) + ' ' + localTime(at);

function ScheduleForm({ entry, busy, save, cancel }: {
  entry?: ScheduleRow; busy: boolean; save: (command: ScheduleCommand) => void; cancel: () => void;
}) {
  const [draft, setDraft] = useState<ScheduleDraft>(() => {
    const later = Date.now() + 5 * 60_000;
    if (!entry) return { title: '', date: localDay(later), time: localTime(later), repeat: 'once' };
    const { title, date, time, repeat } = entry;
    return { title, date, time, repeat };
  });
  const sameTime = entry && entry.date === draft.date && entry.time === draft.time;
  const at = dayTime(draft.date, draft.time, sameTime ? 'stored' : 'strict');
  const valid = draft.title.trim() && Number.isFinite(at);
  return (
    <form className="agenda-form" autoComplete="off" onSubmit={event => {
      event.preventDefault();
      if (valid && !busy) save(entry ? { action: 'edit', id: entry.id, draft } : { action: 'add', draft });
    }}>
      <label className="luna-field">事项
        <input autoFocus id="agenda-title" className="luna-input" value={draft.title} placeholder="想记下什么？"
          maxLength={titleLimit} required onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      <div className="agenda-when">
        <label className="luna-field">{draft.repeat === 'once' ? '日期' : '开始日期'}
          <input id="agenda-date" type="date" required className="luna-input" min="1970-01-01" max="9999-12-31"
            value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} />
        </label>
        <label className="luna-field">时间
          <input id="agenda-time" type="time" required className="luna-input" value={draft.time}
            onChange={event => setDraft({ ...draft, time: event.target.value })} />
        </label>
      </div>
      <label className="luna-field">重复
        <select id="agenda-repeat" className="luna-input" value={draft.repeat}
          onChange={event => setDraft({ ...draft, repeat: event.target.value as ScheduleDraft['repeat'] })}>
          {Object.entries(repeats).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </label>
      <span className="luna-hint">按本机时间提醒，桌面不显示事项内容。
        {draft.repeat !== 'once' && '每次完成只勾掉当次，错过时保留最近一次。'}</span>
      {Number.isFinite(at) && localTime(at) !== draft.time &&
        <span className="luna-hint">本机时钟在这一天跳过了该时段，当天按 {localTime(at)} 提醒。</span>}
      <div className="agenda-actions">
        <button type="button" className="luna-mini-link-btn" disabled={busy} onClick={cancel}>取消</button>
        <button type="submit" className="luna-mini-link-btn agenda-primary" disabled={busy || !valid}>保存日程</button>
      </div>
    </form>
  );
}

function Entry({ entry, today, busy, edit, change }: {
  entry: ScheduleRow; today: string; busy: boolean;
  edit: () => void; change: (command: ScheduleCommand) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const { status, at, repeat, id } = entry;
  const pending = status === 'due' || status === 'snoozed';
  const canFinish = pending || (status === 'upcoming' && (repeat === 'once' || localDay(at) === today));
  const action = (name: 'delete' | 'snooze' | 'done') => change({ action: name, id });
  return (
    <article className="agenda-entry" data-state={status}>
      <div className="agenda-caption">
        <span>{status === 'snoozed' && '稍后 · '}{stamp(at, today)}</span>
        <span>{repeats[repeat]}</span>
      </div>
      <strong>{entry.title}</strong>
      {entry.completedToday && repeat !== 'once' && <span className="luna-hint">今天已完成，以上为下次时间</span>}
      {pending && repeat !== 'once' && entry.next && status === 'due' &&
        <span className="luna-hint">下次 {stamp(entry.next, today)}</span>}
      {confirm && <span className="luna-hint">{repeat === 'once' ? '删除这条日程？' : '删除整条重复日程和以后的提醒？'}</span>}
      <div className="agenda-actions">
        {confirm ? <>
          <button className="luna-mini-link-btn" onClick={() => setConfirm(false)}>取消</button>
          <button className="luna-mini-link-btn agenda-primary" disabled={busy} onClick={() => action('delete')}>确认删除</button>
        </> : <>
          {canFinish && <button className="luna-mini-link-btn" disabled={busy} onClick={() => action('done')}>
            <Check size={12} />完成</button>}
          {status === 'due' && <button className="luna-mini-link-btn" disabled={busy}
            onClick={() => action('snooze')}>{snoozeMinutes} 分钟后提醒</button>}
          <button className="luna-mini-link-btn agenda-edit" title="编辑日程" aria-label="编辑日程"
            disabled={busy} onClick={edit}><Pencil size={13} /></button>
          <button className="luna-mini-link-btn" title="删除日程" aria-label="删除日程"
            disabled={busy} onClick={() => setConfirm(true)}><Trash2 size={13} /></button>
        </>}
      </div>
    </article>
  );
}

// Only an explicitly expanded status window requests the private entries.
// Closing the panel unmounts this component and drops every draft and row.
export function ScheduleCard({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<ScheduleView>();
  const [editing, setEditing] = useState<ScheduleRow | 'new'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [retry, setRetry] = useState(0);
  const gate = useRef({ hidden: document.hidden, locked: false, generation: 0, quietRevision: -1, failed: false });
  const blocked = () => gate.current.hidden || document.hidden;
  const close = () => {
    gate.current.generation++;
    setExpanded(false);
    setView(undefined);
    setEditing(undefined);
    setBusy(false);
    setError('');
    setSyncError('');
  };
  useEffect(() => {
    // A withdrawn panel is still logically open. Retire pending replies
    // immediately and fetch only a new summary once both gates reopen.
    const state = gate.current;
    const sync = (firstSnapshot = false) => {
      const previous = state.hidden;
      const hidden = document.hidden || state.locked;
      state.hidden = hidden;
      if (hidden && !previous) close();
      if (!hidden && (previous || state.failed || firstSnapshot)) setRetry(v => v + 1);
    };
    const off = window.luna.onQuietChanged(snapshot => {
      if (snapshot.revision <= state.quietRevision) return;
      const first = state.quietRevision < 0;
      state.quietRevision = snapshot.revision;
      state.locked = snapshot.locked || snapshot.suspended;
      // The card can mount during a lock and miss its start notification.
      sync(first);
    });
    const visibility = () => sync();
    document.addEventListener('visibilitychange', visibility);
    sync();
    return () => {
      state.generation++;
      off();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  useEffect(() => {
    let live = true, seq = 0;
    const generation = gate.current.generation;
    const read = async () => {
      if (blocked() || generation !== gate.current.generation) return;
      const ticket = ++seq;
      const current = () => live && seq === ticket && generation === gate.current.generation && !blocked();
      try {
        const result = await window.luna.getSchedule(expanded);
        if (!current()) return;
        gate.current.failed = false;
        if ('error' in result) setSyncError(result.error);
        else {
          setSyncError('');
          if (result.view.openAgenda) setExpanded(true);
          setView(prev => prev && prev.revision > result.view.revision ? prev : result.view);
        }
      } catch {
        if (current()) {
          gate.current.failed = true;
          setSyncError(readFailed);
        }
      }
    };
    const off = window.luna.onScheduleChanged(() => void read());
    void read();
    return () => { live = false; off(); };
  }, [expanded, retry]);

  async function change(command: ScheduleCommand) {
    if (busy || !view || blocked()) return;
    const generation = gate.current.generation;
    const current = () => generation === gate.current.generation && !blocked();
    setBusy(true);
    setError('');
    try {
      const result = await window.luna.changeSchedule(command, view.revision);
      if (!current()) return;
      if ('error' in result) {
        setError(result.error);
        setRetry(v => v + 1);
      } else {
        setSyncError('');
        setView(prev => prev && prev.revision > result.view.revision ? prev : result.view);
        setEditing(undefined);
      }
    } catch { if (current()) setSyncError(readFailed); }
    finally { if (current()) setBusy(false); }
  }
  const message = syncError || error;
  const notice = message && <div role="alert" className="agenda-alert">{message} <button className="luna-mini-link-btn"
    onClick={() => { setError(''); setSyncError(''); setRetry(v => v + 1); }}>刷新</button></div>;
  if (!expanded) return <>
    <section className="luna-agenda">
      <button className="agenda-summary" onClick={() => { if (!blocked()) setExpanded(true); }} aria-expanded="false">
        <CalendarDays size={18} />
        <span><strong>轻量日程</strong>
          {view && <>　今天 {view.count} 项{view.pending > 0 && <b> · 待处理 {view.pending}</b>}</>}
          <small>{view?.next ? '下一项　' + stamp(view.next, view.today) : '查看与添加事项'}</small>
        </span>
        <ChevronRight size={15} />
      </button>
      {notice}
    </section>
    {children}
  </>;
  const rows = view?.rows;
  const groups = sectionNames.map(() => [] as ScheduleRow[]);
  if (view && rows) {
    for (const entry of rows) {
      const group = entry.status === 'due' ? 0 : entry.status === 'done' ? 3 : localDay(entry.at) === view.today ? 1 : 2;
      groups[group].push(entry);
    }
  }
  return (
    <section className="luna-agenda is-open">
      <div className="agenda-bar">
        <button className="luna-mini-link-btn" aria-label="收起日程" disabled={busy} onClick={close}>
          <ChevronLeft size={13} />轻量日程</button>
        {!editing && <button className="luna-mini-link-btn agenda-primary" disabled={busy || !rows}
          onClick={() => { setError(''); setEditing('new'); }}><Plus size={13} />添加事项</button>}
      </div>
      {notice}
      {editing ? <ScheduleForm entry={editing === 'new' ? undefined : editing} save={change} busy={busy}
        cancel={() => { setEditing(undefined); setError(''); }} /> :
        !view || !rows?.length ? <p className="luna-hint">{rows ? '还没有安排。记下一件事，到点我会提醒你。' : !message && '正在读取日程…'}</p> :
        groups.map((entries, index) => entries.length > 0 && <div key={index} className="agenda-group">
          <h4>{sectionNames[index]} · {entries.length}</h4>
          {entries.sort((a, b) => index === 3 ? b.at - a.at : a.at - b.at).map(entry =>
            <Entry key={entry.id} entry={entry} today={view.today} busy={busy} change={change}
              edit={() => { setEditing(entry); setError(''); }} />)}
        </div>)}
    </section>
  );
}
