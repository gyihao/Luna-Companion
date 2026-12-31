// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import { BookOpen, Feather, Heart, History, PenLine, RefreshCw } from 'lucide-react';
import type { JournalAction, JournalPreferences, JournalView } from '../../../shared/journal';
import type { LunaSettings } from '../../../shared/types';
import { localDay } from '../../../shared/schedule';
import { MemoryNotebook } from '../MemoryNotebook';
import { getAsahiUiAssets } from '../../asahi-ui';
import { Reader } from './Reader';
import { Front, HistoryImport, Writing } from './Pages';

const sections = {
  read: [BookOpen, '翻阅'], front: [Feather, '扉页'], memory: [Heart, '她记得的事'],
  history: [History, '补录往事'], write: [PenLine, '落笔'],
} as const;
type Section = keyof typeof sections;
export type JournalTask = {
  busy: boolean;
  setDirty: (value: boolean) => void;
  apply: (action: JournalAction) => Promise<JournalView | undefined>;
};
interface Props {
  settings: LunaSettings;
  draft: LunaSettings;
  change: (prefs: JournalPreferences) => void;
  onSaveJournal?: (prefs: JournalPreferences) => Promise<void>;
  close: () => void;
  permissions: () => void;
  budgetRequest: boolean;
  visitBudget: () => void;
  stay: () => void;
}

export function Journal({ settings, draft, close, permissions, change, onSaveJournal, budgetRequest, visitBudget, stay }: Props) {
  const [section, select] = useState<Section>('read');
  const [view, display] = useState<JournalView>();
  const [offset, page] = useState(0);
  const [day, choose] = useState(() => localDay(Date.now()));
  const [busy, wait] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, inform] = useState('');
  const pending = useRef<JournalAction['type'] | null>(null);
  const preview = useRef(false);
  const version = useRef(0);
  function cancelPending() {
    if (!preview.current && pending.current !== 'write') return;
    preview.current = false;
    void window.luna.journal({ type: 'cancel' }).catch(() => {});
  }

  async function apply(action: JournalAction) {
    if (pending.current) return;
    const epoch = ++version.current;
    pending.current = action.type;
    if (action.type === 'preview') preview.current = true;
    wait(true);
    inform('');
    try {
      const next = await window.luna.journal(action);
      if (epoch !== version.current) return;
      inform(next.notice ?? '');
      preview.current = !!next.preview;
      if (action.type === 'preview' || action.type === 'cancel') {
        display(old => old && ({ ...old, preview: next.preview }));
      } else {
        if (offset && (action.type === 'favorite' || action.type === 'note' || action.type === 'delete')) {
          // Edits return the newest batch. Keep the older volume in view
          // without asking the main process which entry to display.
          const older = await window.luna.journal({ type: 'open', offset }).catch(() => undefined);
          if (epoch !== version.current) return;
          if (older) {
            display(older);
            return older;
          }
        }
        display(next);
        page(action.type === 'open' ? action.offset ?? 0 : 0);
        if (action.type === 'open' || action.type === 'write') {
          const entry = action.type === 'write'
            ? next.entries.find(row => row.day === action.day && row.mode === action.mode)
            : next.entries[0];
          if (entry) choose(entry.day);
          if (entry && action.type === 'write') select('read');
        }
      }
      return next;
    } catch {
      if (epoch !== version.current) return;
      inform('手账未能更新，请检查已保存的权限与内容后重试。');
      if (action.type === 'cancel' || action.type === 'import' || action.type === 'preview') {
        cancelPending();
        display(old => old && ({ ...old, preview: undefined }));
      }
    } finally {
      if (epoch === version.current) {
        pending.current = null;
        wait(false);
      }
    }
  }

  useEffect(() => {
    // A single read per explicit opening. Within this batch, selecting a
    // day, browsing an entry and switching tabs never call the main process.
    let mounted = true;
    queueMicrotask(() => { if (mounted) void apply({ type: 'open' }); });
    const lock = window.luna.onQuietChanged(snapshot => {
      if (snapshot.locked || snapshot.suspended) close();
    });
    const changed = window.luna.onJournalChanged(() => {
      version.current++;
      cancelPending();
      display(undefined);
      pending.current = null;
      wait(false);
      inform('手账有了更新，请重新翻开。');
    });
    return () => {
      mounted = false;
      version.current++;
      cancelPending();
      lock();
      changed();
    };
  }, []);

  useEffect(() => {
    if (section === 'read' && view?.status?.unread && !busy) {
      void apply({ type: 'mark-read' });
    }
  }, [section, view?.status?.unread, busy]);

  function switchTo(tab: Section) {
    if (section === tab || busy) return;
    if (preview.current) {
      cancelPending();
      display(old => old && ({ ...old, preview: undefined }));
    }
    if (!view && section === 'memory') void apply({ type: 'open' });
    select(tab);
    inform('');
  }
  const unfinished = dirty || pending.current === 'write' || !!view?.preview;
  useEffect(() => {
    if (budgetRequest && !unfinished && !busy) visitBudget();
  }, [budgetRequest, unfinished, busy, visitBudget]);
  const task = { apply, busy, setDirty };
  const asahi = getAsahiUiAssets();
  return <section className="journal" aria-label="露娜的手账">
    <header>
      <h2>露娜的手账</h2>
      <nav aria-label="手账目录">
        {(Object.keys(sections) as Section[]).map(key => {
          const [Icon, text] = sections[key];
          return <button key={key} type="button" aria-pressed={section === key} disabled={busy || (!view && section !== 'memory')}
            onClick={() => switchTo(key)}><Icon size={14} />{text}</button>;
        })}
      </nav>
    </header>
    <div className="journal-book" data-page={section}>
      {section === 'memory' ? <div className="journal-memory">
        {asahi.full && <div className="journal-asahi-banner">
          <img src={asahi.full} alt="小朝日" className="journal-asahi-full" />
          <small>这些是露娜珍藏在本机的共同记忆，你可以随时修订或忘却。</small>
        </div>}
        <MemoryNotebook settings={settings} draft={draft} />
        <button type="button" onClick={permissions}>管理记忆来源、期限与分享权限</button>
      </div> : !view ? <div className="journal-load">
        <BookOpen size={32} />
        {busy ? '正在翻开手账…' :
          <button type="button" onClick={() => void apply({ type: 'open' })}><RefreshCw size={15} />重新翻开</button>}
      </div> : <>
        {section === 'read' && <Reader key={offset} {...task} view={view} offset={offset} day={day} choose={choose}
          write={() => switchTo('write')} />}
        {section === 'front' && <Front {...task} front={view.front} name={settings.persona.userTitle} />}
        {section === 'write' && <Writing {...task} day={day} settings={settings} draft={draft} status={view.status}
          change={change} onSaveJournal={onSaveJournal} permissions={permissions} />}
        {section === 'history' && <HistoryImport {...task} settings={settings} preview={view.preview}
          permissions={permissions} />}
      </>}
    </div>
    <footer role="status">{budgetRequest && unfinished ? <span role="alert">
      前往用量与预算会中断写作或放弃当前编辑。{' '}
      <button type="button" onClick={stay}>留在手账</button>{' '}
      <button type="button" onClick={visitBudget}>放弃并前往</button>
    </span> : busy ? (pending.current === 'write' ? '露娜正在落笔…' : '正在整理手账…')
      : notice || '翻阅只在本机进行。露娜不会知道你正在读哪一页。'}</footer>
  </section>;
}
