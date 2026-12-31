// SPDX-License-Identifier: MPL-2.0
import { normalizePosture, type LunaSettings } from '../../shared/types';
import { lifeMax, lifeMin, lifeSeconds, type LifeIntervals } from '../../shared/life-intervals';
import { NumberField } from './RemarkSettings';

type Appearance = LunaSettings['appearance'];
const labels = { stand: '站姿', sit: '坐姿', cross: '交叠腿' };

export function PosturePreferences({ appearance, change }: {
  appearance: Appearance;
  change: (patch: Partial<Appearance>) => void;
}) {
  const full = appearance.framing === 'full';
  const saved = normalizePosture(appearance.posture);
  const interval = (key: keyof LifeIntervals, name: string) =>
    <NumberField name={name} unit="秒" min={lifeMin} max={lifeMax}
      n={lifeSeconds(key, appearance[key])} set={n => change({ [key]: n })} />;
  return (
    <div className="luna-field">
      <label className="luna-label" htmlFor="luna-posture">全身姿势</label>
      <select id="luna-posture" className="luna-input" value={full ? saved : ''}
        onChange={event => change({ framing: 'full', posture: normalizePosture(event.currentTarget.value) })}>
        {!full && <option disabled value="">选择姿势并切换到全身</option>}
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <span className="luna-hint" id="luna-posture-hint">
        全身时按所选姿势呈现；开启家具与生活的自由活动时，露娜会随场景自然入座与起身。
      </span>
      <label className="luna-switch-row">
        <strong className="luna-label">自动轻舒肩</strong>
        <input id="luna-auto-stretch" type="checkbox" checked={appearance.autoStretch === true} aria-describedby="luna-stretch-hint"
          onChange={event => change({ autoStretch: event.currentTarget.checked })} />
      </label>
      {interval('stretchSeconds', '舒肩间隔')}
      <span className="luna-hint" id="luna-stretch-hint">
        近景和全身都可用。露娜在空闲或平稳读页时放松双肩，手选姿势不影响此开关。
      </span>
      <label className="luna-switch-row">
        <strong className="luna-label">自动红茶小歇</strong>
        <input id="luna-auto-tea" type="checkbox" checked={appearance.autoTea === true} aria-describedby="luna-tea-hint"
          onChange={event => change({ autoTea: event.currentTarget.checked })} />
      </label>
      {interval('teaSeconds', '喝茶间隔')}
      <span className="luna-hint" id="luna-tea-hint">
        读手账时会先收本再端杯。番茄钟休息时另有一次喝茶机会。关闭自动后仍可右键选择「神情与互动 → 红茶小歇」。
      </span>
      <span className="luna-hint">
        两项间隔可分别填 {lifeMin}～{lifeMax} 秒。仅在适合时动作，专注、免打扰或隐藏时暂停计时，恢复后不会连着补演。
      </span>
    </div>
  );
}
