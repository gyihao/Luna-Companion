// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState } from 'react';
import type { LunaSettings, PlatformStatusSnapshot } from '../../shared/types';

function HintInput({ id, shared }: { id: string; shared: boolean }) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  async function submit(clear: boolean) {
    if (pending || (!clear && !text.trim())) return;
    setPending(true);
    try {
      const accepted = await window.luna.shareTaskHint(clear ? '' : text.trim(), id);
      if (accepted) {
        setText('');
        setNotice(clear ? '已清除本轮简述。' : '已交给露娜，本轮最多暂存两分钟。');
      } else {
        setNotice('未能提交。请确认任务仍在进行，并去掉路径、链接、代码或敏感内容。');
      }
    } catch {
      setNotice('暂时无法提交，请稍后重试。');
    } finally {
      setPending(false);
    }
  }
  return <>
    <span className="luna-hint">
      桥接只同步状态。可手写一句话，任务结束或出现多个主任务时清除，最长两分钟。
      {shared ? '已允许在 AI 工作吐槽中发给当前接口。' : '当前只在本机暂存，发送权限见「资料权限」。'}
    </span>
    <input type="text" className="luna-input" aria-label="Antigravity 本轮任务简述" maxLength={96}
      autoComplete="off" spellCheck={false} disabled={pending} value={text} placeholder="例如，给模组设计新的科技树"
      onChange={event => { setText(event.currentTarget.value); setNotice(''); }} />
    <div className="luna-status-row">
      <button type="button" className="luna-mini-link-btn" disabled={pending} onClick={() => void submit(true)}>清除本轮简述</button>
      <button type="button" className="luna-secondary-btn" disabled={pending || !text.trim()}
        onClick={() => void submit(false)}>交给露娜</button>
    </div>
    {notice && <span className="luna-hint" role="status">{notice}</span>}
  </>;
}

export function TaskHintPanel({ saved, draft }: { saved: LunaSettings; draft: LunaSettings }) {
  const allowed = (s: LunaSettings) => s.watchers.antigravityEnabled && s.remarks?.readAntigravity === true;
  const enabled = allowed(saved) && allowed(draft);
  const [id, setId] = useState<string>();
  useEffect(() => {
    if (!enabled) { setId(undefined); return; }
    let active = true;
    function accept({ antigravity }: PlatformStatusSnapshot) {
      if (!active) return;
      const tasks = antigravity.tasks?.filter(t => t.state === 'running' || t.state === 'waiting');
      setId(antigravity.connected && antigravity.state === 'running' && tasks?.length === 1 &&
        tasks[0].state === 'running' ? tasks[0].id : undefined);
    }
    let pushed = false;
    const off = window.luna.onPlatformStatus(next => { pushed = true; accept(next); });
    void window.luna.getPlatformStatus().then(next => { if (!pushed) accept(next); }).catch(() => {});
    return () => { active = false; off(); };
  }, [enabled]);
  const shared = saved.remarks?.shareWork && saved.remarks.online && saved.remarks.work &&
    (saved.activeProvider === 'gemini-api' || saved.activeProvider === 'openai-compat');
  return <section className="luna-subcard">
    <strong className="luna-label">Antigravity · 本轮任务简述</strong>
    {!enabled ? <span className="luna-hint">先开启上方的桥接同步和「资料权限」里的 Antigravity 手动简述，保存后可手写一句本轮任务。</span>
      : id ? <HintInput key={id} id={id} shared={shared} />
      : <span className="luna-hint" role="status">Antigravity 只有一个主任务正在运行时，可以告诉露娜你在做什么。</span>}
  </section>;
}
