// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import { Feather, Plus, X } from 'lucide-react';
import { memorySources, memoryUses, memoryAccess, mayShareMemory } from '../../../shared/memory-policy';
import type { FrontPage, JournalStatus, JournalView, JournalPreferences } from '../../../shared/journal';
import type { LunaSettings } from '../../../shared/types';
import { localDay } from '../../../shared/schedule';
import { getAsahiUiAssets } from '../../asahi-ui';
import { sourceNames, useNames } from '../PhaseThreeSettings';
import type { JournalTask } from './Journal';

function currentModel(settings: LunaSettings) {
  if (settings.activeProvider === 'gemini-api') return 'Gemini · ' + settings.gemini.model;
  if (settings.activeProvider === 'openai-compat') {
    try {
      return new URL(settings.openaiCompat.baseUrl).origin + ' · ' + settings.openaiCompat.model;
    } catch { return ''; }
  }
  return '';
}

export function Front({ front, name, apply, busy, setDirty }: JournalTask & { front?: FrontPage; name: string }) {
  const [editing, edit] = useState(!front);
  const [title, setTitle] = useState(front?.name ?? name.slice(0, 16));
  const [met, setMet] = useState(front?.met ?? '');
  const [dates, setDates] = useState(front?.dates ?? []);
  const [past, setPast] = useState(front?.past ?? '');
  const dirty = editing && (title !== (front?.name ?? name.slice(0, 16)) || met !== (front?.met ?? '') ||
    past !== (front?.past ?? '') || JSON.stringify(dates) !== JSON.stringify(front?.dates ?? []));
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  const today = localDay(Date.now());
  const asahi = getAsahiUiAssets();
  return <>
    <aside className="journal-page journal-inscription">
      <div className="journal-paint" />
      <h3>扉　页</h3>
      <p>{front?.dedication || '把初识那天的事写在这里吧。'}</p>
      <div className="journal-sign"><Feather size={17} />露娜</div>
    </aside>
    <article className="journal-page journal-form">
      {asahi.full && <div className="journal-asahi-banner">
        <img src={asahi.full} alt="小朝日" className="journal-asahi-full" />
        <small>扉页由你落款，与露娜的寄语相对而立。</small>
      </div>}
      {front && !editing ? <>
        <h3>致　{front.name}</h3>
        {front.met && <p>相识于　{front.met}</p>}
        {!!front.dates.length && <>
          <h4>重要的日子</h4>
          {front.dates.map(({ day, label }, index) => <div key={index}>{day}　{label}</div>)}
        </>}
        {front.past && <>
          <h4>往事　<small>由你补充</small></h4>
          <p>{front.past}</p>
        </>}
        <button type="button" onClick={() => edit(true)}>修改扉页</button>
      </> : <>
        <h3>写在最前面</h3>
        <small>扉页单独保存在本机，寄语由露娜在本机写下。这里的往事不作为模型素材。</small>
        <div className="journal-row">
          <label>称呼<input aria-label="扉页称呼" maxLength={16} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>相识日<input type="date" min="1970-01-01" max={today} value={met} onChange={e => setMet(e.target.value)} /></label>
        </div>
        <div className="journal-row">重要日期
          <button type="button" disabled={dates.length >= 12} onClick={() => setDates([...dates, { day: today, label: '' }])}>
            <Plus size={14} />添加</button>
        </div>
        {dates.map(({ day, label }, index) => <div className="journal-row" key={index}>
          <input aria-label="重要日期" type="date" value={day} min="1970-01-01"
            onChange={e => setDates(dates.map((v, i) => i === index ? { ...v, day: e.target.value } : v))} />
          <input aria-label="日期名称" value={label} maxLength={24} placeholder="这是什么日子？"
            onChange={e => setDates(dates.map((v, i) => i === index ? { ...v, label: e.target.value } : v))} />
          <button type="button" aria-label="移除日期" onClick={() => setDates(dates.filter((_, i) => i !== index))}><X size={14} /></button>
        </div>)}
        <label>往事 · 由你补充<textarea rows={4} maxLength={400} value={past} onChange={e => setPast(e.target.value)} /></label>
        <button type="button" className="journal-primary"
          disabled={busy || !title.trim() || met > today || dates.some(item => !item.day || !item.label.trim())}
          onClick={() => void apply({ type: 'front', value: { name: title.trim(), met, dates, past: past.trim() } })
            .then(next => {
              const saved = next?.front;
              if (saved?.name === title.trim() && saved.met === met && saved.past === past.trim() &&
                  saved.dates.length === dates.length && saved.dates.every((item, i) =>
                    item.day === dates[i].day && item.label === dates[i].label.trim())) edit(false);
            })}>在本机保存扉页</button>
      </>}
    </article>
  </>;
}

type PolicyProps = JournalTask & { settings: LunaSettings; permissions(): void };

export function HistoryImport({ settings, apply, busy, preview, permissions }: PolicyProps & {
  preview: JournalView['preview'];
}) {
  const today = localDay(Date.now());
  const asahi = getAsahiUiAssets();
  const [archive, select] = useState<'current' | 'legacy'>('current');
  const [from, start] = useState(today);
  const [to, end] = useState(today);
  const [checked, check] = useState(false);
  const [keys, choose] = useState<string[]>([]);
  const access = memoryAccess(settings, 'chat');
  const uses = memoryUses.filter(use => mayShareMemory(settings, 'chat', use, 'primary')).map(use => useNames[use]);
  const valid = from && to && from >= '1970-01-01' && from <= to && to <= today && Date.parse(to) - Date.parse(from) < 366 * 86400000;
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => { void apply({ type: 'cancel' }); }, 600000);
    return () => clearTimeout(timer);
  }, [preview]);
  return <>
    <aside className="journal-page journal-form">
      {asahi.full && <div className="journal-asahi-banner">
        <img src={asahi.full} alt="小朝日" className="journal-asahi-full" />
        <small>只在本机筛选，挑出值得留存的片段。</small>
      </div>}
      <h3>一　挑一段往事</h3>
      <small>只在本机从选定的聊天中筛选你说过的喜好、计划等。不请求模型，不导入整段对话。</small>
      <div className="journal-row">
        {(['current', 'legacy'] as const).map(key => <button type="button" key={key} aria-pressed={archive === key}
          disabled={busy || !!preview} onClick={() => { select(key); check(false); }}>
          {key === 'current' ? '当前聊天' : '旧版聊天'}</button>)}
      </div>
      <label>从<input type="date" value={from} min="1970-01-01" max={to || today} disabled={busy || !!preview}
        onChange={e => { start(e.target.value); check(false); }} /></label>
      <label>到<input type="date" value={to} min={from} max={today} disabled={busy || !!preview}
        onChange={e => { end(e.target.value); check(false); }} /></label>
      <small>{!valid && '请检查范围。'}一次最多 366 天、100 条，预览保留 10 分钟。</small>
      {access.remember ? <>
        <label><input type="checkbox" checked={checked} disabled={busy || !!preview}
          onChange={e => check(e.target.checked)} />允许按上述范围在本机筛选，已知悉导入后的分享范围</label>
        <button type="button" className="journal-primary" disabled={busy || !valid || !!preview || !checked}
          onClick={() => {
            choose([]); check(false);
            void apply({ type: 'preview', archive, from, to, localOnly: true });
          }}>在本机预览</button>
      </> : <small>请先开启并保存「聊天」的感知和长期记住。</small>}
    </aside>
    <article className="journal-page journal-form">
      <h3>二　只留下想记住的事</h3>
      <small>导入后按已保存的聊天来源权限处理，自原消息发送时起保留 {access.days} 天。
        {uses.length ? '相关片段可发给当前模型 ' + currentModel(settings) + '，用于' + uses.join('、') + '。'
          : '目前只在本机保存，不向模型分享。'}备用模型不会收到这些片段。</small>
      {!preview ? <>
        <button type="button" onClick={permissions}>管理记忆和分享权限</button>
        <div className="journal-blank"><Feather size={30} />预览后，请逐条勾选。</div>
      </> : <>
        <div className="journal-candidates">
          {preview.items.map(item => <label key={item.key}>
            <input type="checkbox" checked={keys.includes(item.key)} disabled={busy}
              onChange={e => choose(e.target.checked ? [...keys, item.key] : keys.filter(key => key !== item.key))} />
            {item.day} · {{ statement: '陈述', plan: '计划', wish: '愿望' }[item.kind]}　{item.summary}</label>)}
          {!preview.items.length && <small>没有找到适合补录的内容。</small>}
        </div>
        <div className="journal-row">
          <button type="button" disabled={busy} onClick={() => void apply({ type: 'cancel' })}>取消预览</button>
          <button type="button" className="journal-primary" disabled={busy || !keys.length}
            onClick={() => void apply({ type: 'import', token: preview.token, keys })}>确认导入 {keys.length} 条</button>
        </div>
      </>}
    </article>
  </>;
}

export function Writing({ settings, draft, status, change, onSaveJournal, apply, busy, day, permissions, setDirty }: PolicyProps & {
  draft: LunaSettings; status?: JournalStatus; change(prefs: JournalPreferences): void;
  onSaveJournal?: (prefs: JournalPreferences) => Promise<void>; day: string;
}) {
  const today = localDay(Date.now());
  const [date, choose] = useState(day);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [saveIssue, setSaveIssue] = useState('');
  const sources = memorySources.filter(id => mayShareMemory(settings, id, 'diary', 'primary')).map(id => sourceNames[id]);
  const model = currentModel(settings);
  const ready = !!model && sources.length > 0;
  const draftCutoff = draft.journal.cutoffHour ?? 21;
  const savedCutoff = settings.journal.cutoffHour ?? 21;
  const pending = draft.journal.diary !== settings.journal.diary ||
    draft.journal.essay !== settings.journal.essay || draftCutoff !== savedCutoff;
  // A draft grant from the settings page has not reached the store yet.
  // Saving the clock alone must not acknowledge an ungranted writing mode.
  const needsGrant = !ready && ((draft.journal.diary && !settings.journal.diary) ||
    (draft.journal.essay && !settings.journal.essay));
  const dirty = savingPrefs || date !== day;
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  return <>
    <aside className="journal-page journal-form">
      <div className="journal-paint" />
      <h3>自动落笔</h3>
      {(['diary', 'essay'] as const).map(mode => <label key={mode}>
        <input type="checkbox" checked={draft.journal[mode]} disabled={busy || savingPrefs || (!ready && !draft.journal[mode])}
          onChange={e => change({ ...draft.journal, [mode]: e.target.checked })} />
        {mode === 'diary' ? '让露娜写日记' : '让露娜偶尔写随笔'}</label>)}
      <label className="journal-row">
        <span>晚间落笔时刻</span>
        <select aria-label="晚间落笔时刻" value={draftCutoff} disabled={busy || savingPrefs}
          onChange={e => change({ ...draft.journal, cutoffHour: Number(e.target.value) })}>
          {[18, 19, 20, 21, 22, 23].map(h => <option key={h} value={h}>{h}:00 后</option>)}
        </select>
      </label>
      <small>仅用已获准的经历。当天的事在 {draftCutoff}:00 后再写，近 3 天（含今天）有素材的日期会自动补写。桌宠的书写动作不影响手账。</small>
      <small>自动写作至少间隔一小时。当天手账请求达到 4 次后停止自动写作，手动与备用也计次。</small>
      {!ready && <small>请先返回偏好设置，保存当前模型和允许用于日记的记忆来源，再开启自动落笔。</small>}
      {onSaveJournal ? <button type="button" className="journal-primary" disabled={busy || savingPrefs || !pending || needsGrant}
        onClick={() => {
          setSaveIssue('');
          setSavingPrefs(true);
          void onSaveJournal(draft.journal).catch(error => {
            setSaveIssue(String(error).includes('模型或授权已更改') ? '模型或授权已更改，请重新核对落笔设置。'
              : '未能保存自动落笔设置。草稿仍在，请检查程序目录是否可写后重试。');
          }).finally(() => setSavingPrefs(false));
        }}>{savingPrefs ? '正在保存…' : '保存自动落笔设置'}</button>
        : <strong>{pending ? '有改动，请返回偏好保存。' : '开关随偏好一起保存。'}</strong>}
      {saveIssue && <small role="alert">{saveIssue}</small>}
      {status && <div className="journal-status-card">
        <strong>手账状态小贴士</strong>
        <small>今日可用素材：{status.todayMaterials} 条 · {status.dailyCount === null
          ? '账本暂不可用，已暂停在线写作。本地手账仍可阅读和编辑。'
          : '今日已写：' + status.dailyCount + ' / ' + status.dailyCap + ' 次'}</small>
        <small>未说出口的念头：{status.unsaidCount} 条{status.lastOutcome ? ' · 上次：' + status.lastOutcome : ''}</small>
      </div>}
    </aside>
    <article className="journal-page journal-form">
      <h3>请露娜写一篇</h3>
      <small>以下使用已保存的权限，无需开启自动落笔。每次最多发送 8 条相关素材，计入 API 用量。没有适合的素材就留白。</small>
      <strong>当前模型　{model || '离线和 Antigravity 不可用'}</strong>
      <small>日记与随笔可用的来源　{sources.join('、') || '尚未授权'}。扉页和批注不发送，已授权的备用模型仅能收到通用题意。</small>
      <button type="button" onClick={permissions}>管理记忆和分享权限</button>
      <div className="journal-row">
        <label>经历日期<input type="date" aria-label="经历日期" value={date} min="1970-01-01" max={today}
          disabled={busy} onChange={e => choose(e.target.value)} /></label>
        <button type="button" disabled={busy} onClick={() => choose(today)}>今天</button>
      </div>
      <div className="journal-row">
        {(['diary', 'essay'] as const).map(mode => <button type="button" className="journal-primary" key={mode}
          disabled={busy || !ready || !date || date > today || date < '1970-01-01'}
          onClick={() => void apply({ type: 'write', day: date, mode })}>发给当前模型写{mode === 'diary' ? '日记' : '随笔'}</button>)}
      </div>
    </article>
  </>;
}
