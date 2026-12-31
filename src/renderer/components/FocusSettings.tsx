// SPDX-License-Identifier: MPL-2.0
import { normalizeFocusPreferences, type FocusPreferences } from '../../shared/focus-timer';

const fields = [
  { key: 'focusMinutes', id: 'luna-focus-minutes', label: '专注' },
  { key: 'restMinutes', id: 'luna-rest-minutes', label: '休息' },
] as const;

export function invalidFocusField(settings: FocusPreferences) {
  const valid = normalizeFocusPreferences(settings);
  return fields.find(({ key }) => settings[key] !== valid[key])?.label;
}

export function FocusSettings({ settings, saved, change }: {
  settings: FocusPreferences;
  saved: FocusPreferences;
  change: (patch: Partial<FocusPreferences>) => void;
}) {
  const valid = normalizeFocusPreferences(settings);
  return (
    <section className="luna-subcard" aria-label="番茄钟与专注陪伴">
      <label className="luna-switch-row">
        <strong className="luna-label">番茄钟与专注陪伴</strong>
        <input id="luna-focus-enabled" type="checkbox" checked={settings.focusEnabled}
          aria-describedby="luna-focus-hint"
          onChange={event => change({
            focusEnabled: event.currentTarget.checked,
            // Turning the feature off should not require completing a half-edited field.
            focusMinutes: settings.focusMinutes === valid.focusMinutes ? settings.focusMinutes : saved.focusMinutes,
            restMinutes: settings.restMinutes === valid.restMinutes ? settings.restMinutes : saved.restMinutes,
          })} />
      </label>
      <div className="luna-two-col">
        {fields.map(({ key, id, label }) => (
          <label key={key} className="luna-field">
            <span className="luna-label">{label}（分钟）</span>
            <input id={id} className="luna-input" type="number" min={1} max={180} step={1}
              disabled={!settings.focusEnabled} aria-invalid={settings[key] !== valid[key]} aria-describedby="luna-focus-duration"
              value={Number.isFinite(settings[key]) ? settings[key] : ''}
              onChange={event => change({ [key]: event.currentTarget.valueAsNumber })} />
          </label>
        ))}
      </div>
      <span className="luna-hint" id="luna-focus-hint">
        保存后，在状态卡「桌面陪伴」开始专注。露娜会安静陪你，到点时若有空就用小动作提醒一次。休息和下一轮都由你开始。
      </span>
      <span className="luna-hint" id="luna-focus-duration">
        {settings.focusEnabled ? '每段可设 1 至 180 分钟，改时长不影响正在计时的这一段。' : '开启番茄钟后才能调整专注和休息时长。'}关闭并保存会取消本轮。
      </span>
    </section>
  );
}
