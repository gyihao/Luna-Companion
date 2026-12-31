// SPDX-License-Identifier: MPL-2.0
import { normalizeChatContext, type ChatContextOptions } from '../../shared/chat-context';
import type { ProviderKind } from '../../shared/types';

export function ChatContextSettings({ value, provider, change }: {
  value: ChatContextOptions;
  provider: ProviderKind;
  change(value: ChatContextOptions): void;
}) {
  const enabled = normalizeChatContext(value);
  const api = provider === 'gemini-api' || provider === 'openai-compat';
  const option = (key: keyof ChatContextOptions, title: string, requiresApi = false) => {
    const reason = provider === 'offline' || (requiresApi && !api) ? 'luna-chat-provider-hint'
      : (key === 'goal' || key === 'progress') && !enabled.work ? 'luna-chat-work-hint'
      : key === 'titles' && !enabled.entertainment ? 'luna-chat-entertainment-hint' : undefined;
    return <label><input type="checkbox" checked={enabled[key]} disabled={!!reason} aria-describedby={reason}
      onChange={e => change(normalizeChatContext({ ...enabled, [key]: e.currentTarget.checked }))} />{title}</label>;
  };
  return <div className="luna-form-stack luna-remark-settings">
    <section className="luna-subcard">
      <strong className="luna-label">聊天时让露娜了解当前情况</strong>
      <span className="luna-hint">只在你发送聊天时附给当前引擎，与主动点评分开授权。回复可能复述这些信息并留在聊天记录里。</span>
      {!api && <span className="luna-hint" id="luna-chat-provider-hint">{provider === 'offline'
        ? '离线陪伴不发送情境。请先在「智能引擎」选择在线引擎。'
        : 'Antigravity 只接收状态。要附上简述、进展、标题或点评，请在「智能引擎」选择 Gemini API 或兼容接口。'}</span>}
      <div className="luna-remark-numbers">
        {option('time', '本机时间与专注阶段')}
        {option('pose', '露娜的姿势与动作')}
        {option('touch', '最近一次触碰（两分钟内）')}
      </div>
      {option('work', '工作状态、子代理数量与最近结果')}
      <div className="luna-remark-numbers">
        {option('goal', '附上本轮工作简述', true)}
        {option('progress', '附上 Codex 最新公开进展', true)}
      </div>
      {api && <span id="luna-chat-work-hint" className="luna-hint">{enabled.work
        ? '还需在下方「本机任务感知」允许提取相应内容。关闭工作状态会取消这两项。'
        : '先勾选「工作状态」，才能附上简述或进展。'}</span>}
      <div className="luna-remark-numbers">
        {option('entertainment', '正在听歌、观影或游戏')}
        {option('titles', '附上歌名、歌手、视频标题或游戏名', true)}
      </div>
      {api && <span id="luna-chat-entertainment-hint" className="luna-hint">{enabled.entertainment
        ? '歌名、歌手和视频标题还需在「娱乐陪伴」允许读取。关闭娱乐状态会取消标题分享。'
        : '先勾选「正在听歌、观影或游戏」，才能附上标题或游戏名。'}</span>}
      {option('remark', '接话时附上最近实际显示的 AI 点评及获准的依据（两分钟内）', true)}
      {api && <span className="luna-hint">筛选无法排除所有隐私。多任务不混用摘要，也不自动附图。</span>}
    </section>
  </div>;
}
