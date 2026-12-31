// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings } from '../../shared/types';
import { quietAppLimit, type pendingPrivateApp } from '../../shared/quiet-apps';

type Preferences = Pick<LunaSettings['watchers'], 'foregroundEnabled' | 'windowTitleEnabled' | 'privateApps'>;

interface ForegroundPreferencesProps {
  settings: Preferences;
  change: (patch: Partial<Preferences>) => void;
  input: string;
  setInput: (value: string) => void;
  pending: ReturnType<typeof pendingPrivateApp>;
}

export function ForegroundPreferences({ settings, change, input, setInput, pending }: ForegroundPreferencesProps) {
  const enabled = settings.foregroundEnabled === true;
  const names = settings.privateApps ?? [];
  const add = () => {
    if (!pending.exe) return;
    change({ privateApps: [...names, pending.exe] });
    setInput('');
  };
  return (
    <section className="luna-subcard" aria-label="前台应用感知">
      <label className="luna-switch-row">
        <strong className="luna-label">前台应用感知</strong>
        <input id="luna-foreground-enabled" type="checkbox" checked={enabled}
          aria-describedby="luna-foreground-hint luna-foreground-privacy"
          onChange={e => change({ foregroundEnabled: e.currentTarget.checked, windowTitleEnabled: false })} />
      </label>
      <span className="luna-hint" id="luna-foreground-hint">
        开启后，本机助手按前台程序文件名识别编程、绘画、写作与阅读。停留约 15 秒，空闲的露娜才会做一个无声的小动作，半小时内最多一次。
      </span>
      <label className="luna-switch-row">
        <span>用窗口标题辅助识别</span>
        <input id="luna-window-title-enabled" type="checkbox" disabled={!enabled}
          checked={enabled && settings.windowTitleEnabled === true}
          aria-describedby="luna-window-title-hint luna-foreground-privacy"
          onChange={e => change({ windowTitleEnabled: e.currentTarget.checked })} />
      </label>
      <span className="luna-hint" id="luna-window-title-hint">
        {!enabled && '先开启「前台应用感知」，才能勾选标题识别。'}
        仅对记事本、VS Code（Code.exe）和 Notepad++ 读取标题，按文件扩展名细分场景。浏览器、聊天软件和未知应用的标题不会读取。
      </span>
      <span className="luna-hint" id="luna-foreground-privacy">
        识别到的程序名和标题原文不离开助手。只传场景类别，不记录历史，不调用模型。关闭前台感知会一并关闭标题读取，停止这项检测和回应。
      </span>
      <div className="luna-quiet-app-heading">
        <strong className="luna-label">隐私排除名单 · {names.length} / {quietAppLimit}</strong>
        <span className="luna-hint">仅在本机保存，关闭感知后保留</span>
      </div>
      <span className="luna-hint" id="luna-private-app-hint">
        填写完整的 .exe 文件名，不区分大小写。同名应用都跳过分类、标题读取和相关回应。上方的免打扰名单仍单独生效。
      </span>
      {names.map(exe => (
        <div className="luna-private-rule" key={exe}>
          <span>{exe}</span>
          <button className="luna-mini-link-btn" type="button" aria-label={`从隐私排除名单移除 ${exe}`}
            onClick={() => change({ privateApps: names.filter(name => name !== exe) })}>移除</button>
        </div>
      ))}
      <div className="luna-private-edit">
        <input className="luna-input" id="luna-private-app-exe" type="text"
          aria-label="排除的应用程序文件名" placeholder="例如 Code.exe" autoComplete="off" spellCheck={false}
          value={input} aria-invalid={!!pending.error}
          aria-describedby={pending.error ? 'luna-private-app-error' : 'luna-private-app-hint'}
          onChange={e => setInput(e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }} />
        <button className="luna-secondary-btn" id="luna-private-app-add" type="button"
          disabled={!pending.exe} onClick={add}>添加</button>
      </div>
      {pending.error && <span className="luna-chatter-invalid" id="luna-private-app-error">{pending.error}</span>}
      {pending.exe && <span className="luna-hint">点「添加」可继续填写。直接保存也会加入这一项。</span>}
    </section>
  );
}
