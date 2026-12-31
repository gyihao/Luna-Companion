// SPDX-License-Identifier: MPL-2.0
import { BookOpen, Sparkles, Moon } from 'lucide-react';
import { normalizeAutonomy, type AutonomyPreferences } from '../../shared/autonomy';
import { modelPermission } from './model-permission';
import { choiceSources, mayRecallForChoice } from '../../shared/memory-policy';
import type { LunaSettings } from '../../shared/types';
import { sourceNames } from './PhaseThreeSettings';

export interface AutonomyProps {
  saved: LunaSettings;
  draft: LunaSettings;
  onNavigate?(page: 'provider' | 'records'): void;
  onAutonomyChange(next: AutonomyPreferences): void;
}

const modes = {
  classic: [BookOpen, '经典'],
  smart: [Sparkles, '智能'],
  autonomous: [Moon, '自主'],
} as const;

export function AutonomySettings({ saved, draft, onAutonomyChange, onNavigate }: AutonomyProps) {
  const model = modelPermission(saved, draft);
  const value = normalizeAutonomy(draft.autonomy, !model.label);
  const patch = (changes: Partial<AutonomyPreferences>) =>
    onAutonomyChange(normalizeAutonomy({ ...value, ...changes }, !model.label));
  const sources = choiceSources.filter(key => mayRecallForChoice(draft, key));
  const requests = value.think || value.interact || value.routine;
  const canRecall = !!model.label && sources.length > 0 && requests;
  const p = draft.companionship;
  const autonomous = value.mode === 'autonomous';
  const option = (key: Exclude<keyof AutonomyPreferences, 'mode'>, text: string,
    enabled = !!model.label, description?: string) =>
    <label><input type="checkbox" checked={value[key] && enabled} disabled={!enabled} aria-describedby={description}
      onChange={e => patch({ [key]: e.target.checked })} />{text}</label>;
  const link = (page: 'provider' | 'records', title: string) => onNavigate &&
    <button type="button" className="autonomy-link" onClick={() => onNavigate(page)}>{title}</button>;

  return <section className="company-autonomy" aria-label="陪伴方式">
    <div className="autonomy-modes">
      <strong>陪伴方式</strong>
      {(Object.keys(modes) as AutonomyPreferences['mode'][]).map(mode => {
        const [Icon, name] = modes[mode];
        return <button type="button" key={mode} aria-pressed={value.mode === mode}
          aria-describedby={'mode-' + mode} onClick={() => patch({ mode })}><Icon size={16} />{name}</button>;
      })}
    </div>
    <dl className="autonomy-guide">
      <div id="mode-classic" data-current={value.mode === 'classic'}><dt>经典</dt><dd>按设定的节奏做动作、搭话，沿用原有点评。</dd></div>
      <div id="mode-smart" data-current={value.mode === 'smart'}><dt>智能</dt><dd>看当下是否适合互动。比如你刚回来，她可能靠近你，也可能安静陪着。</dd></div>
      <div id="mode-autonomous" data-current={autonomous}><dt>自主</dt><dd>在智能基础上，她还会自己安排空闲时间，比如安静读书 6～14 分钟。开启 AI 互动判断后，她也能晚点再考虑是否邀请你。</dd></div>
    </dl>
    {value.mode !== 'classic' && <div className="autonomy-options">
      {option('habits', '在本机参考相处习惯', true, 'habit-help')}
      <span className="luna-hint" id="habit-help">只参考已记住的明确约定，如「以后少打扰我」。离线也能用。</span>
      <strong>{model.label ? '可选 AI 判断　·　' + model.label : '可选 AI 判断'}</strong>
      <div className="luna-hint" id="choice-help">
        {model.reason || '按需调用，每次只选一个行为，也可以保持安静。与点评共用小时上限，计入每日预算。'}
        {!model.label && link('provider', '去模型与备用')}
      </div>
      <div className="autonomy-requests">
        {option('think', 'AI 自主思考', !!model.label, 'choice-help')}
        {option('interact', 'AI 判断是否主动互动', !!model.label, 'choice-help')}
        {autonomous && option('routine', 'AI 安排生活', !!model.label, 'choice-help')}
      </div>
      {model.label && <span className="luna-hint">思考决定是否安静陪伴，互动决定是否邀请聊天或等摸头。{autonomous && '生活安排还可以选择读书。'}</span>}
      {option('recall', '允许当前模型参考最多两条记忆摘要', canRecall, 'recall-help')}
      <div className="luna-hint" id="recall-help">
        {!model.label ? '保存可用的主模型后，开启至少一项 AI 判断，再到「共同记忆」选择可用于主动陪伴的来源。' : <>
          {!requests && '先开启上面至少一项 AI 判断。'}
          {!sources.length
            ? <>在「共同记忆」为聊天、手动补充、时间或共同活动开启「长期记住」和「主动陪伴」。{link('records', '去共同记忆')}</>
            : <>已允许用于主动陪伴的来源有{sources.map(key => sourceNames[key]).join('、')}。备用模型不收到摘要。</>}
        </>}
      </div>
      {p.mode === 'quiet' ? <span className="luna-hint">安静档会暂停 AI 互动判断和摸头邀请。</span>
        : (!p.invitations || !p.inviteChance || !p.expression.chance) && <span className="luna-hint">邀请已暂停。要让她主动等摸头，请打开「主动邀请互动」，并把邀请和神态概率设为非零。</span>}
      {autonomous && !p.action.chance && <span className="luna-hint">完整动作概率为 0，她暂时不会自主读书。</span>}
    </div>}
  </section>;
}
