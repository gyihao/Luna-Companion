// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, QuietAppRule } from '../../shared/types';
import { quietAppLimit, type pendingQuietApp } from '../../shared/quiet-apps';

type Preferences = Pick<LunaSettings['watchers'],
  | 'quietMode'
  | 'lockQuietEnabled'
  | 'fullscreenQuietEnabled'
  | 'appQuietEnabled'
  | 'quietApps'
  | 'quietScheduleEnabled'
  | 'quietScheduleStart'
  | 'quietScheduleEnd'>;

interface QuietPreferencesProps {
  settings: Preferences;
  change: (patch: Partial<Preferences>) => void;
  input: QuietAppRule;
  setInput: (input: QuietAppRule) => void;
  pending: ReturnType<typeof pendingQuietApp>;
}

function Mode({ id, rule, change }: {
  id?: string;
  rule: QuietAppRule;
  change: (rule: QuietAppRule) => void;
}) {
  return (
    <select className="luna-input" id={id} value={rule.mode}
      aria-label={id ? '新应用的免打扰方式' : `${rule.exe} 的免打扰方式`}
      onChange={e => change({ ...rule, mode: e.currentTarget.value === 'hide' ? 'hide' : 'quiet' })}>
      <option value="quiet">安静陪伴</option>
      <option value="hide">暂时退场</option>
    </select>
  );
}

export function QuietPreferences({ settings, change, input, setInput, pending }: QuietPreferencesProps) {
  const rules = settings.quietApps ?? [];
  const add = () => {
    if (!pending.rule) return;
    change({ quietApps: [...rules, pending.rule] });
    setInput({ ...input, exe: '' });
  };
  return (
    <section className="luna-subcard" aria-label="免打扰">
      <strong className="luna-label">免打扰</strong>
      <label className="luna-switch-row">
        <span>安静陪伴</span>
        <input id="luna-quiet-mode" type="checkbox" checked={settings.quietMode}
          onChange={e => change({ quietMode: e.currentTarget.checked })} />
      </label>
      <span className="luna-hint">
        露娜会留在桌边，工作时照常读手账。暂时收起主动提醒、额外动作和朝日小助手。仍可与她对话，也可从托盘随时切换。
      </span>
      <label className="luna-switch-row">
        <span>定时免打扰</span>
        <input id="luna-quiet-schedule" type="checkbox" checked={settings.quietScheduleEnabled === true}
          onChange={e => change({ quietScheduleEnabled: e.currentTarget.checked })} />
      </label>
      <div className="luna-quiet-schedule-times" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <label className="luna-field" style={{ flex: 1 }}>开始
          <input id="luna-quiet-schedule-start" className="luna-input" type="time"
            disabled={settings.quietScheduleEnabled !== true}
            value={settings.quietScheduleStart ?? '01:00'}
            onChange={e => change({ quietScheduleStart: e.currentTarget.value })} />
        </label>
        <label className="luna-field" style={{ flex: 1 }}>结束
          <input id="luna-quiet-schedule-end" className="luna-input" type="time"
            disabled={settings.quietScheduleEnabled !== true}
            value={settings.quietScheduleEnd ?? '07:00'}
            onChange={e => change({ quietScheduleEnd: e.currentTarget.value })} />
        </label>
      </div>
      <span className="luna-hint">
        在设定时段内自动进入安静陪伴，支持跨午夜时段（如 01:00 至 07:00）。
      </span>
      <label className="luna-switch-row">
        <span>锁屏或休眠时自动免打扰</span>
        <input id="luna-lock-quiet" type="checkbox" checked={settings.lockQuietEnabled}
          onChange={e => change({ lockQuietEnabled: e.currentTarget.checked })} />
      </label>
      <span className="luna-hint">仅在本机判断。关闭后，锁屏或休眠将无法自动清除临时聊天、暂停提醒与部分后台任务。</span>
      <label className="luna-switch-row">
        <span>同屏全屏时暂时退场</span>
        <input id="luna-fullscreen-quiet" type="checkbox" checked={settings.fullscreenQuietEnabled !== false}
          onChange={e => change({ fullscreenQuietEnabled: e.currentTarget.checked })} />
      </label>
      <span className="luna-hint">
        前台应用占满露娜所在的屏幕时，她会先让开。普通最大化和另一块屏幕上的全屏不受影响。
      </span>
      <label className="luna-switch-row">
        <span>按应用名单免打扰</span>
        <input id="luna-app-quiet" type="checkbox" checked={settings.appQuietEnabled === true}
          onChange={e => change({ appQuietEnabled: e.currentTarget.checked })} />
      </label>
      <span className="luna-hint" id="luna-quiet-app-hint">
        只匹配前台程序的完整 .exe 文件名，不区分大小写。名单适用于所有屏幕，若同时触发全屏退场，优先退场。
        免打扰匹配在本机进行，无需窗口标题。关闭名单或清空后，这一项不再查询程序名。下方的前台应用感知单独控制。
      </span>
      <div className="luna-quiet-app-heading">
        <strong className="luna-label">应用名单 · {rules.length} / {quietAppLimit}</strong>
        <span className="luna-hint">{settings.appQuietEnabled ? '保存后生效' : '已关闭，保存后保留名单'}</span>
      </div>
      {rules.map((rule, index) => (
        <div className="luna-quiet-rule" key={rule.exe} data-exe={rule.exe}>
          <span title={rule.exe}>{rule.exe}</span>
          <Mode rule={rule} change={next => change({
            quietApps: rules.map((item, i) => i === index ? next : item),
          })} />
          <button className="luna-mini-link-btn" type="button" aria-label={`移除 ${rule.exe}`}
            onClick={() => change({ quietApps: rules.filter((_, i) => i !== index) })}>移除</button>
        </div>
      ))}
      <div className="luna-quiet-edit">
        <input className="luna-input" id="luna-quiet-app-exe" type="text"
          aria-label="应用程序文件名" placeholder="例如 Game.exe" autoComplete="off" spellCheck={false}
          value={input.exe} aria-invalid={!!pending.error}
          aria-describedby={pending.error ? 'luna-quiet-app-error' : 'luna-quiet-app-hint'}
          onChange={e => setInput({ ...input, exe: e.currentTarget.value })}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }} />
        <Mode id="luna-quiet-app-mode" rule={input} change={setInput} />
        <button className="luna-secondary-btn" id="luna-quiet-app-add" type="button"
          disabled={!pending.rule} onClick={add}>添加</button>
      </div>
      {pending.error && <span className="luna-chatter-invalid" id="luna-quiet-app-error">{pending.error}</span>}
      {pending.rule && <span className="luna-hint">点「添加」可继续填写。直接保存也会加入这一项。</span>}
    </section>
  );
}
