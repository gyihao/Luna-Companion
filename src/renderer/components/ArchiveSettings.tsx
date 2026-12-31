// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import type { ArchiveAction, ArchiveResult } from '../../shared/archive';
import type { LunaSettings } from '../../shared/types';
import { sourceNames } from './PhaseThreeSettings';

export function ArchiveSettings({ settings, autoBackup, change }: {
  settings: LunaSettings; autoBackup: boolean; change: (value: boolean) => void;
}) {
  const [result, set] = useState<ArchiveResult>({ notice: '' });
  const [busy, wait] = useState(false);
  const [mode, choose] = useState<'export' | 'preview'>();
  const [style, include] = useState(false);
  const [confirm, acknowledge] = useState(false);
  const password = useRef<HTMLInputElement>(null), repeat = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const preview = result.preview;
  const clear = () => {
    if (password.current) password.current.value = '';
    if (repeat.current) repeat.current.value = '';
    choose(undefined); acknowledge(false); include(false);
  };
  async function send(action: ArchiveAction) {
    const n = ++seq.current;
    clear(); wait(true);
    try {
      const next = await window.luna.archive(action);
      if (n === seq.current) set(next);
    } catch {
      if (n === seq.current) set({ notice: '请重新打开档案迁移后再试。' });
    } finally { if (n === seq.current) wait(false); }
  }
  useEffect(() => {
    void send({ type: 'status' });
    const off = window.luna.onQuietChanged?.(q => {
      if (q.locked || q.suspended) {
        ++seq.current;
        clear(); set({ notice: '已取消，请重新预览。' }); wait(false);
      }
    });
    return () => { ++seq.current; off?.(); void window.luna.archive({ type: 'cancel' }).catch(() => {}); };
  }, [settings.autoBackup]);
  function transfer() {
    const value = password.current?.value ?? '';
    if (value.trim().length < 10 || mode === 'export' && value !== repeat.current?.value) {
      set(prev => ({ ...prev, notice: '请填写至少 10 位密码，导出时两次输入须一致。' }));
      return;
    }
    void send(mode === 'export' ? { type: 'export', password: value } :
      { type: 'preview', source: 'file', password: value });
  }
  return <section className="life-settings" aria-label="档案迁移">
    <h3>留一份相处的记录</h3>
    <p>只收已获准保存的共同记忆、习惯和关联手账，以及扉页、界面与语气。聊天原文、密钥、服务配置和分享权限都留在原机。</p>
    <fieldset disabled={busy}>
    {!preview && !mode && <>
      <label><input type="checkbox" checked={autoBackup} onChange={e => change(e.target.checked)} /> 本机自动备份</label>
      <p id="luna-backup-hint">{!settings.autoBackup && (autoBackup ? '请先保存设置，再使用「立即备份」。' : '开启并保存后才能立即备份。')}
        资料变动后约半分钟更新一份系统加密副本，正常退出时补存。关闭并保存会删除自动副本。纠正、遗忘等操作会清除旧备份和回退点。</p>
      <div>
        <button type="button" disabled={!settings.autoBackup} aria-describedby="luna-backup-hint" onClick={() => send({ type: 'backup' })}>立即备份</button>
        <button type="button" disabled={!result.automatic} aria-describedby="luna-preview-hint" onClick={() => send({ type: 'preview', source: 'automatic' })}>预览本机备份</button>
        <button type="button" disabled={!result.rollback} aria-describedby="luna-preview-hint" onClick={() => send({ type: 'preview', source: 'rollback' })}>预览回退点</button>
      </div>
      <p id="luna-preview-hint">有本机备份后才能预览。恢复档案前会保留一个回退点，方便撤回上次恢复。</p>
      <h3>换一台电脑</h3>
      <p>在新电脑先选好允许记住的来源并保存，再预览导入。外部副本需要自行保管和删除，遗忘不会改写已导出的文件。</p>
      <div><button type="button" onClick={() => choose('export')}>导出加密档案</button>
        <button type="button" onClick={() => choose('preview')}>从文件导入</button></div></>}
    {mode && <>
      <h3>{mode === 'export' ? '设置档案密码' : '输入原档案密码'}</h3>
      <p>请使用至少 10 位的独立密码，遗失后无法找回。密码只用于本次操作。</p>
      <input aria-label="档案密码" ref={password} type="password" autoComplete="new-password" maxLength={256} />
      {mode === 'export' && <input aria-label="再次输入档案密码" placeholder="再次输入" ref={repeat}
        type="password" autoComplete="new-password" maxLength={256} />}
      <div><button type="button" onClick={transfer}>{mode === 'export' ? '选择保存位置' : '选择文件并预览'}</button>
        <button type="button" onClick={clear}>取消</button></div></>}
    {preview && <>
      <h3>恢复预览　{new Date(preview.created).toLocaleString('zh-CN')}</h3>
      <p>共同记忆 {preview.memories} 条，手账 {preview.pages} 篇，{preview.front ? '含扉页' : '无扉页'}。
        保留本机 {preview.kept ?? 0} 条，跳过 {preview.skipped} 条。</p>
      {!!preview.skippedSources?.length && <p>尚未授权的来源　{preview.skippedSources.map(id => sourceNames[id]).join('、')}</p>}
      <p>{preview.damaged ? '本机档案已损坏，将单独保留原文件并重建。' :
        '恢复会替换本机可恢复的记忆和手账，先保存本机回退点。'}预览 10 分钟内有效。请先保存其他偏好。</p>
      {preview.style && <label><input type="checkbox" checked={style} onChange={e => include(e.target.checked)} /> 一并使用档案里的界面与语气</label>}
      <label><input type="checkbox" checked={confirm} onChange={e => acknowledge(e.target.checked)} /> 我确认替换资料</label>
      <div><button type="button" disabled={!confirm} onClick={() => send({ type: 'restore', token: preview.token, withStyle: style })}>确认恢复</button>
        <button type="button" onClick={() => { void window.luna.archive({ type: 'cancel' }); void send({ type: 'status' }); }}>取消</button></div></>}
    </fieldset>
    <p role="status">{busy ? '正在处理，请稍候…' : result.notice}</p>
  </section>;
}
