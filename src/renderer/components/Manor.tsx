// SPDX-License-Identifier: MPL-2.0
import { useEffect, useState, type CSSProperties } from 'react';
import { Moon, Sun, Monitor, Clock, RotateCcw } from 'lucide-react';
import { defaultManor, isNight, layers, type Manor, type Surface } from '../../shared/manor';

const surfaces = Object.keys(layers) as Surface[];
const themes = { day: ['樱花庭院', Sun], night: ['月下洋馆', Moon], system: ['跟随系统', Monitor], clock: ['日夜轮换', Clock] } as const;

export function useManor(value = defaultManor, gaming = false) {
  const current = () => isNight(value.theme, window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false, new Date().getHours());
  const [night, setNight] = useState(current);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const sync = () => setNight(current());
    sync();
    if (value.theme === 'system') media?.addEventListener('change', sync);
    const timer = value.theme === 'clock' ? window.setInterval?.(sync, 60000) : undefined;
    return () => { media?.removeEventListener('change', sync); if (timer !== undefined) window.clearInterval?.(timer); };
  }, [value.theme]);
  const style: Record<string, string | number> = {
    '--manor-blur': value.blur + 'px', '--manor-font': value.fontSize + 'px',
  };
  for (const key of surfaces) {
    const dim = gaming && (key === 'invite' || key === 'bubble') ? value.gameDim : 0;
    style['--manor-' + key] = Math.max(10, value.levels[key] - dim) / 100;
  }
  return { 'data-manor': night ? 'night' : 'day', 'data-brighten': value.brighten, style: style as CSSProperties };
}

export function ManorSettings({ value = defaultManor, change }: { value: Manor; change: (next: Manor) => void }) {
  const patch = (next: Partial<Manor>) => change({ ...value, ...next });
  const slider = (key: string, label: string, n: number, set: (v: number) => void, min = 10, max = 100, unit = '%') =>
    <label key={key} className="manor-range">{label}
      <input type="range" id={'manor-' + key} min={min} max={max} value={n} aria-valuetext={n + unit}
        onChange={e => set(e.currentTarget.valueAsNumber)} />
      <output>{n}{unit}</output>
    </label>;
  return <div className="luna-form-stack">
    <div className="manor-themes">{(Object.keys(themes) as Manor['theme'][]).map(key => {
      const [name, Icon] = themes[key];
      return <button type="button" key={key} aria-pressed={value.theme === key}
        onClick={() => patch({ theme: key })}><Icon size={19} />{name}</button>;
    })}</div>
    <span className="luna-hint">日夜轮换在早上 7 点和晚上 7 点切换。这里可预览主题，保存后同步到其他窗口。</span>
    <section className="luna-subcard">
      <strong className="luna-label">不透明度</strong>
      <span className="luna-hint">数值越低越通透。文字和金边保持清晰，立绘单独控制。拖动「全部面板」可同时设置六个界面。</span>
      {slider('all', '全部面板', value.levels.settings, n => {
        const levels = { ...value.levels };
        for (const key of surfaces) if (key !== 'pet') levels[key] = n;
        patch({ levels });
      })}
      {surfaces.map(key => slider(key, layers[key], value.levels[key], n => patch({ levels: { ...value.levels, [key]: n } })))}
      {slider('game', '游戏气泡再降低', value.gameDim, gameDim => patch({ gameDim }), 0, 70, ' 点')}
      <span className="luna-hint">每点降低一个百分点。气泡设为 80%，游戏中再降低 20 点，就会显示为 60%。邀请卡也会一起变淡，最低保留 10%。</span>
      {slider('blur', '磨砂强度', value.blur, blur => patch({ blur }), 0, 32, ' px')}
      <span className="luna-hint">设为 0 关闭磨砂。窗口外桌面的模糊效果取决于系统合成支持。</span>
      {slider('font', '聊天字号', value.fontSize, fontSize => patch({ fontSize }), 12, 22, ' px')}
      <label className="luna-switch-row">悬停时加深面板或气泡底色
        <input type="checkbox" checked={value.brighten} onChange={e => patch({ brighten: e.target.checked })} />
      </label>
      <label className="luna-switch-row">右键打开樱屋敷快捷菜单
        <input type="checkbox" checked={value.quickMenu} onChange={e => patch({ quickMenu: e.target.checked })} />
      </label>
    </section>
    <button className="luna-secondary-btn" type="button" onClick={() => change(structuredClone(defaultManor))}>
      <RotateCcw size={14} /> 恢复界面默认值</button>
  </div>;
}
