// SPDX-License-Identifier: MPL-2.0
import { useState } from 'react';
import { reductions } from '../../shared/memory-plans';
import { sceneNames } from '../../shared/entertainment';
import { choiceSources, memoryAccess, memorySources, memoryUses, normalizeMemoryPolicy,
  type MemoryPolicy, type MemorySource, type SourcePolicy } from '../../shared/memory-policy';
import type { LunaSettings } from '../../shared/types';
import { NumberField } from './RemarkSettings';

export const sourceNames = {
  chat: '聊天', manual: '手动补充', touch: '触摸习惯', time: '时间', activity: '共同活动',
  work: 'Codex 工作概况', workBrief: 'Codex 工作简述',
  agyWork: 'Antigravity 工作概况', agyBrief: 'Antigravity 手填简述', music: '音乐', video: '观影', game: '游戏', schedule: '日程',
};
export const useNames = { chat: '聊天', remarks: '主动陪伴', diary: '日记', memory: '记忆整理' };

type MemoryPage = 'provider' | 'work' | 'entertainment' | 'time' | 'records' | 'appearance' | 'privacy' | 'desktop' | 'companion';
type MemoryProps = {
  settings: LunaSettings;
  saved: LunaSettings;
  model: { label: string; reason: string };
  change(value: MemoryPolicy): void;
  onNavigate(page: MemoryPage): void;
};

// Match the media grant reset in Store.saveSettings. A pending change of
// title sources or exclusions cannot authorize previously recorded titles.
export function mediaScope({ watchers: w, entertainment: e }: LunaSettings) {
  return JSON.stringify([w.privateApps, w.appQuietEnabled, w.quietApps,
    e.games, e.aimpEnabled, e.biliEnabled, e.metadata]);
}

function sourceSteps(id: MemorySource, { watchers: w, entertainment: e, remarks }: LunaSettings) {
  const steps: [MemoryPage, string][] = [];
  if ((id === 'work' || id === 'workBrief') && !w.codexEnabled)
    steps.push(['work', '在「工作陪伴」开启 Codex 进度观测']);
  if ((id === 'agyWork' || id === 'agyBrief') && !w.antigravityEnabled)
    steps.push(['work', '在「工作陪伴」接收 Antigravity 桥接状态']);
  if (id === 'workBrief' && !remarks.readCodex)
    steps.push(['privacy', '在「资料权限」允许提取 Codex 首段提示']);
  if (id === 'agyBrief' && !remarks.readAntigravity)
    steps.push(['privacy', '在「资料权限」允许手动分享本轮简述']);
  if (id === 'schedule' && !w.scheduleEnabled)
    steps.push(['time', '在「时间与日程」开启轻量日程']);
  if (id === 'music' || id === 'video' || id === 'game') {
    const missing = [];
    if (!e[id].enabled) missing.push('「' + sceneNames[id] + '」自动识别');
    if (id !== 'game' && !e.metadata) missing.push('标题读取');
    if (missing.length) steps.push(['entertainment', '在「娱乐陪伴」开启' + missing.join('和')]);
  }
  return steps;
}

export function MemoryPermissions({ settings, saved, model, change, onNavigate }: MemoryProps) {
  const [expanded, setExpanded] = useState(true);
  const policy = normalizeMemoryPolicy(settings.memoryPolicy);
  const mediaChanged = mediaScope(settings) !== mediaScope(saved);
  const restricts = reductions(saved, settings).length > 0;
  const link = (page: MemoryPage, label: string) =>
    <button key={page} type="button" className="luna-mini-link-btn" onClick={() => onNavigate(page)}>{label}</button>;
  return <section className="luna-remark-settings">
    <section className="luna-subcard luna-memory-policy">
      <strong className="luna-label">共同记忆 · 来源与保存期限</strong>
      <span className="luna-hint" id="memory-howto">先勾「允许感知」，再勾「长期记住」，露娜才会在本机保存摘记。每类默认保留 30 天，可单独调整。只想留在本机，模型用途全部留空即可。</span>
      <details className="memory-guide" open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
        <summary>长期记住哪些内容？</summary>
        <p><strong>聊天与手动补充</strong>　你明确说过的喜好、计划和结果，以及亲手填写的事。临时聊天、勾选不记的消息除外，不自动补录历史。</p>
        <p><strong>触摸、时间与共同活动</strong>　多次出现的互动、常聊天的时段和一起专注的经历，不逐次记录点击。</p>
        <p><strong>工作概况与简述</strong>　概况只记多次完成任务的经历。简述只记 Codex 任务类别或你手填的 Antigravity 短句。</p>
        <p><strong>娱乐与日程</strong>　反复出现的歌名、游戏名和视频标题。日程记事项和时间，到期不算完成。</p>
      </details>
      <span className="luna-hint">「允许感知」只让露娜留意已有来源，不会开启桌面识别。关闭任一开关会取消该来源的分享，旧记录可在「她记得的事」单独遗忘。</span>
      {restricts && <span role="status" className="luna-hint memory-reason">保存后将清除旧的本机备份和回退点。缩短期限可能使记忆及相关手账提前到期。</span>}
      <span className="luna-hint" id="memory-model">{model.label
        ? <>保存并恢复分享后，主模型「{model.label}」可按勾选的用途收到相关摘记。备用模型不继承。更换服务、配置或密钥请复核权限，同一服务和账号下仅换型号会沿用授权。主动陪伴只用聊天、手填、时间和共同活动，还需在{link('companion', '相处与节奏')}允许模型参考记忆摘要。日记含随笔，自动落笔请在手账开启。</>
        : <>{model.reason} {link('provider', '前往模型与备用')}</>}</span>
      {mediaChanged && <span className="luna-hint memory-reason" role="status">娱乐来源或排除范围有变。保存会取消音乐、游戏和观影的分享，请保存后再选用途。</span>}
      <div className="luna-storage-cards">
        {memorySources.map(id => {
          const item = policy[id];
          const edit = (patch: Partial<SourcePolicy>) =>
            change(normalizeMemoryPolicy({ ...policy, [id]: { ...item, ...patch } }));
          const available = memoryAccess(settings, id).perceive;
          const mediaReset = mediaChanged && (id === 'music' || id === 'video' || id === 'game');
          const steps = item.perceive && !available ? sourceSteps(id, settings) : [];
          const focusOff = id === 'activity' && !settings.watchers.focusEnabled;
          const blocked = !model.label || mediaReset || !available;
          return <section key={id} data-source={id} className="luna-subcard" aria-label={sourceNames[id]}>
            <strong className="luna-label">{sourceNames[id]}</strong>
            <div className="luna-remark-numbers">
              <label><input type="checkbox" checked={item.perceive}
                onChange={e => edit({ perceive: e.target.checked })} />允许感知</label>
              <label title={!item.perceive ? '先勾选「允许感知」' : undefined}><input type="checkbox"
                aria-describedby={steps.length ? 'steps-' + id : 'memory-howto'} disabled={!item.perceive} checked={item.remember}
                onChange={e => edit({ remember: e.target.checked })} />长期记住</label>
            </div>
            {!!steps.length && <div className="luna-hint memory-reason" id={'steps-' + id}>
              可以先设置保留期限。开始记录前还需{steps.map(([page, label]) => link(page, label))}
            </div>}
            {item.perceive && focusOff && <span className="luna-hint memory-reason">
              新增专注记录或用于主动陪伴，需{link('time', '开启番茄钟与专注陪伴')}
            </span>}
            {item.perceive && id === 'game' && !settings.entertainment.games.length &&
              <span className="luna-hint memory-reason">还没有指定游戏。{link('entertainment', '添加游戏')}</span>}
            {item.remember && <>
              <NumberField name="保留" unit="天" n={item.days} min={1} max={36500} set={days => edit({ days })} />
              <span className="luna-hint">{mediaReset ? '请先保存娱乐范围变动，再选用途。'
                : !model.label ? '分享暂停，请先保存可用的主模型。'
                : !available ? '恢复来源后可选模型用途。' : '允许主模型使用摘记（可不选）'}</span>
              <div className="luna-remark-numbers">
                {memoryUses.map(use => {
                  const selected = item.share.includes(use);
                  const supported = use !== 'memory' && (use !== 'remarks' || choiceSources.some(key => id === key));
                  if (!supported && !selected) return null;
                  return <label key={use}>
                    <input type="checkbox" disabled={!selected && (blocked || (focusOff && use === 'remarks'))}
                      aria-describedby="memory-model" checked={selected}
                      onChange={e => edit({ share: e.target.checked
                        ? [...item.share, use] : item.share.filter(x => x !== use) })} />{useNames[use]}
                    {!supported && '（未使用，可撤销）'}
                  </label>;
                })}
              </div>
            </>}
          </section>;
        })}
      </div>
    </section>
  </section>;
}

const presets = [
  { name: '节制', values: { aiHourly: 6, chance: 30 } },
  { name: '均衡', values: { aiHourly: 12, chance: 60 } },
  { name: '充分', values: { aiHourly: 24, chance: 80 } },
  { name: '高度参与', values: { aiHourly: 48, chance: 100 } },
];

export function UsagePreset({ settings, change }: {
  settings: LunaSettings; change(value: LunaSettings['remarks']): void;
}) {
  const p = settings.remarks;
  const [custom, setCustom] = useState(false);
  const selected = presets.find(({ values: v }) => v.aiHourly === p.aiHourly && v.chance === p.chance);
  return <section className="luna-remark-settings">
    <div className="luna-subcard">
      <label>AI 用量
        <select className="luna-input" aria-label="AI 用量" value={custom ? '自定义' : selected?.name ?? '自定义'}
          onChange={e => {
            const preset = presets.find(item => item.name === e.target.value);
            setCustom(!preset);
            if (preset) change({ ...p, ...preset.values });
          }}>
          {presets.map(item => <option key={item.name}>{item.name}</option>)}
          <option>自定义</option>
        </select>
      </label>
      <div className="luna-remark-numbers">
        <label><input type="checkbox" checked={(p.aiHourly ?? -1) === -1}
          onChange={e => change({ ...p, aiHourly: e.target.checked ? -1 : 12 })} />不额外限制 AI 次数</label>
        {p.aiHourly && p.aiHourly > 0 && <NumberField name="AI 每小时上限" unit="次" min={1} max={720}
          n={p.aiHourly} set={aiHourly => change({ ...p, aiHourly })} />}
      </div>
      <span className="luna-hint">只调整 AI 点评占比和调用上限，备用尝试也计次。仍受说话频率和每日预算限制，不改变本地陪伴节奏或自动开启 AI。</span>
    </div>
  </section>;
}
