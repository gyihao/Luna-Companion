// SPDX-License-Identifier: MPL-2.0
import { furnitureNames, normalizeFurniture, type FurnitureMode, type FurnitureSettings as Options } from '../../shared/furniture';
import type { LunaSettings } from '../../shared/types';

export function FurnitureSettings({ draft, change }: { draft: LunaSettings; change: (value: Options) => void }) {
  const value = normalizeFurniture(draft.furniture);
  const patch = (v: Partial<Options>) => change({ ...value, ...v });
  return <section className="life-settings" aria-label="全身生活场景">
    <h3>露娜的座位</h3>
    <label><input type="checkbox" checked={value.enabled} onChange={e => patch({ enabled: e.target.checked })} /> 使用全身生活场景</label>
    <p id="luna-furniture-hint">
      {draft.appearance.framing !== 'full' && '当前为近景，请在「立绘与动作」把桌面构图改为「全身」才能看到家具。'}
      {value.enabled ? '选定座位后，露娜工作或回应你时会暂时离开，结束后再回来。手选写字不生成日记。'
        : '勾选上方开关后，才能选择座位和自由活动选项。'}
    </p>
    <fieldset disabled={!value.enabled} aria-describedby="luna-furniture-hint">
      <div>{(Object.keys(furnitureNames) as FurnitureMode[]).map(mode => <button type="button" key={mode}
        aria-pressed={value.mode === mode} onClick={() => patch({ mode })}>{furnitureNames[mode]}</button>)}</div>
      <h3>自由活动时</h3>
      <label><input type="checkbox" checked={value.arrival} onChange={e => patch({ arrival: e.target.checked })} /> 每次启动时樱花出场</label>
      <label><input type="checkbox" checked={value.reading} onChange={e => patch({ reading: e.target.checked })} /> 自主读书时坐下翻阅</label>
      <label><input type="checkbox" checked={value.affection} onChange={e => patch({ affection: e.target.checked })} /> 等摸头与温柔陪伴使用座椅</label>
      <p>{value.mode !== 'free' && '切回「自由活动」后，以上三项才生效。'}
        自主读书还需在「陪伴方式」选「自主」。右键「神情与互动」可手选动作，不调用模型。</p>
    </fieldset>
  </section>;
}
