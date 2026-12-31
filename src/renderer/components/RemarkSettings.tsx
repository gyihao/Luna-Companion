// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import { defaultRemarks, type RemarkPreferences } from '../../shared/remarks';
import {
  budgetBlock, defaultBudget, normalizeBudget, resolveLedgerMood,
  type ApiBudget, type ApiUsage, type UsageLedgerSummary, type UsageRangeSummary,
} from '../../shared/api-budget';
import type { ProviderKind } from '../../shared/types';
import { estimateYuan } from '../../shared/quick-usage';
import { getAsahiLedgerAssets } from '../asahi-ui';
import { RemarkStorage } from './RemarkStorage';
import { channels } from '../../shared/remark-routing';

type RangeKey = 'today' | 'yesterday' | 'last7d' | 'last30d' | 'thisMonth';
const labels: Record<string, string> = {
  daily: '日常吐槽', work: '工作点评', media: '娱乐点评', chat: '聊天', diary: '手账', autonomy: '自主思考',
};
const rangeLabels: Record<RangeKey, string> = {
  today: '今日', yesterday: '昨日', last7d: '近 7 天', last30d: '近 30 天', thisMonth: '本月',
};
const isApi = (provider: ProviderKind) => provider === 'gemini-api' || provider === 'openai-compat';

const providerNames = {
  offline: '离线陪伴', 'gemini-api': 'Gemini API', 'openai-compat': '兼容模型', 'agy-cli': 'Antigravity 额度',
};
type Precision = boolean | 'yuan';

// An incomplete edit is never a request to remove a cap. Only an explicit
// zero disables a limit. Integer limits cannot be rounded down to zero.
export function budgetFieldValue(raw: string, precision: Precision, previous: number): number {
  if (!/^\d*\.?\d+(?:e[+-]?\d+)?$/i.test(raw)) return previous;
  const value = Number(raw);
  if (!Number.isFinite(value) || value > 1e12 || (!precision && !Number.isInteger(value))) return previous;
  if (!value && !/^0*\.?0+$/.test(raw)) return previous;
  return precision === 'yuan' ? normalizeBudget({ dailyCost: value }).dailyCost : value;
}

export function NumberField({ name, unit, n, min = 0, max, set, decimal = false, budget = false }: {
  name: string; unit: string; n: number; min?: number; max: number; set: (n: number) => void; decimal?: Precision; budget?: boolean;
}) {
  const [draft, edit] = useState<string>();
  const beforeEdit = useRef(n);
  const yuan = decimal === 'yuan';
  return <label className="luna-remark-number">{name}
    <input type="number" className="luna-input" aria-label={name} aria-description={unit} min={min} max={max}
      step={yuan ? 0.01 : decimal ? 'any' : 1} value={draft ?? (yuan ? n.toFixed(2) : n)} onChange={e => {
        if (draft === undefined) beforeEdit.current = n;
        edit(e.currentTarget.value);
        if (budget) {
          // Keep the last valid protection through an incomplete edit, even
          // when the first cap was just entered and has not yet been saved.
          const next = budgetFieldValue(e.currentTarget.value, decimal, beforeEdit.current);
          if (next > 0 && !beforeEdit.current) beforeEdit.current = next;
          return set(next);
        }
        const num = e.currentTarget.valueAsNumber;
        if (num >= min && num <= max && (decimal || Number.isInteger(num))) set(num);
      }} onBlur={e => {
        const num = e.currentTarget.valueAsNumber;
        if (!budget && Number.isFinite(num)) set(Math.min(max, Math.max(min, decimal ? num : Math.round(num))));
        edit(undefined);
      }} /><span>{unit}</span>
  </label>;
}
function Budget({ value = defaultBudget, change }: { value: ApiBudget; change: (next: ApiBudget) => void }) {
  const [usage, show] = useState<ApiUsage | null>();
  const [ledger, setLedger] = useState<UsageLedgerSummary | null>(null);
  const [range, setRange] = useState<RangeKey>('today');
  const [problem, setProblem] = useState('');
  const advanced = useRef<HTMLDetailsElement>(null);
  const noPrices = !value.inputPrice && !value.outputPrice;
  const caps = [
    value.dailyCalls > 0 && value.dailyCalls.toLocaleString('zh-CN') + ' 次 / 天',
    value.dailyTokens > 0 && value.dailyTokens.toLocaleString('zh-CN') + ' Token / 天',
  ].filter(Boolean).join(' · ');
  const refresh = () => {
    void window.luna.getApiUsage?.().then(show).catch(error => {
      setProblem(/统计损坏|账本受保护/.test(String(error)) ? '今日统计异常，已暂停在线调用。请保留原账本和备份。' : '暂时无法读取今日统计');
      show(null);
    });
    void window.luna.getApiLedger?.().then(setLedger).catch(() => setLedger(null));
  };
  useEffect(() => { void refresh(); }, []);
  const field = (key: Exclude<keyof ApiBudget, 'includeChat' | 'channel'>, name: string, unit: string, decimal = false) =>
    <NumberField budget name={name} unit={unit} n={value[key]} max={1e12} decimal={key === 'dailyCost' ? 'yuan' : decimal}
      set={n => change({ ...value, [key]: n })} />;
  const warning = usage && budgetBlock(usage, value);
  const mood = resolveLedgerMood(usage ?? null, value, ledger?.status);
  const ledgerArt = getAsahiLedgerAssets()[mood];
  const summary: UsageRangeSummary | null = ledger?.status === 'ok' && range !== 'today' ? ledger[range] : null;
  const activeDay = range === 'today' ? usage : null;
  const viewCalls = summary ? summary.calls : (activeDay ? activeDay.chat + activeDay.remarks + (activeDay.diary ?? 0) : 0);
  const viewInput = summary ? summary.input : (activeDay?.input ?? 0);
  const viewOutput = summary ? summary.output : (activeDay?.output ?? 0);
  const viewCost = summary ? summary.cost : (activeDay?.cost ?? 0);
  const viewUnpriced = (summary ? summary.unpriced : activeDay?.unpriced) ?? 0;
  const viewEstimated = (summary ? summary.estimated : activeDay?.estimated) ?? 0;
  const viewCategories = summary ? summary.byPurpose : activeDay?.categories;
  const viewModels = summary ? summary.byModel : activeDay?.models;
  return <section className="luna-subcard luna-api-budget" aria-label="API 用量与预算"
    style={{ position: 'relative', marginTop: ledgerArt ? 68 : undefined, scrollMarginTop: ledgerArt ? 68 : undefined, isolation: 'isolate', zIndex: 1, overflow: 'visible' }}>
    {ledgerArt && <img className="luna-ledger-peek" src={ledgerArt} alt="" aria-hidden="true" data-mood={mood} />}
    <strong className="luna-label">API 用量账本与预算
      <button type="button" className="luna-mini-link-btn" onClick={refresh}>刷新统计</button>
    </strong>
    {(usage?.writeError || ledger?.status === 'write-error') &&
      <strong role="alert">账本保存异常，统计可能不完整。请检查程序目录是否可写。</strong>}
    <div className="guide-choices" role="tablist" aria-label="统计周期">
      {(Object.keys(rangeLabels) as RangeKey[]).map(key =>
        <button key={key} type="button" role="tab" aria-selected={range === key} aria-pressed={range === key}
          onClick={() => setRange(key)}>{rangeLabels[key]}</button>)}
    </div>
    {activeDay || summary ? <>
      <div>
        {range === 'today' && usage
          ? `聊天 ${usage.chat} 次　AI 吐槽 ${usage.remarks} 次　手账 ${usage.diary ?? 0} 次　输入 ${usage.input.toLocaleString()} · 输出 ${usage.output.toLocaleString()} Token`
          : `${rangeLabels[range]}合计 ${viewCalls} 次　输入 ${viewInput.toLocaleString()} · 输出 ${viewOutput.toLocaleString()} Token${summary && summary.daysWithData > 0 ? `（${summary.daysWithData} 天有记录）` : '（该周期无记录）'}`}
      </div>
      <div>已计价部分{estimateYuan(viewCost)}　{viewUnpriced > 0 && viewUnpriced + ' 次未计价　'}
        {viewEstimated > 0 ? `${viewEstimated} 次按文本或预留量估算` : viewCalls > 0 ? '均为接口返回精确用量' : '真实零用量'}</div>
      {viewCategories && Object.keys(viewCategories).length > 0 && <details><summary>按用途查看本机用量</summary>
        {(['chat', 'diary', ...channels, 'autonomy'] as const).map(key => {
          const row = viewCategories[key];
          return row && <div key={key}>{labels[key] ?? key}　{row.calls} 次 · {(row.input + row.output).toLocaleString()} Token · {estimateYuan(row.cost)}</div>;
        })}
      </details>}
      {viewModels && Object.keys(viewModels).length > 0 && <details><summary>按模型查看本机用量</summary>
        {Object.entries(viewModels).map(([model, row]) =>
          <div key={model}>{model}　{row.calls} 次 · {(row.input + row.output).toLocaleString()} Token · {estimateYuan(row.cost)}</div>)}
      </details>}
      {range === 'today' && usage && (value.dailyCalls > 0 || value.dailyCost > 0 || value.dailyTokens > 0) &&
        <div className="luna-budget-room">今日剩余（按当前填写的上限预览）
          {value.dailyCalls > 0 && <b>{Math.max(0, value.dailyCalls - usage.chat - usage.remarks - (usage.diary ?? 0))} 次</b>}
          {value.dailyTokens > 0 && <b>{Math.max(0, value.dailyTokens - usage.input - usage.output).toLocaleString()} Token</b>}
          {value.dailyCost > 0 && <b>{estimateYuan(Math.max(0, value.dailyCost - usage.cost))}</b>}
        </div>}
    </> : <span className="luna-hint">{range !== 'today' ? '此时段账本暂不可用' : usage === null ? problem : '等待本机统计'}</span>}
    <div className="guide-box">
      {field('dailyCost', '每日费用上限', '元 / 天', true)}
      <small>人民币，最低 0.01 元。填 0 仅取消费用上限。</small>
      {warning && warning !== '请先填写模型单价' && <strong role="status">今日{warning}，按此设置将暂停受限请求。</strong>}
      {noPrices ? <span>
        {value.dailyCost > 0
          ? <strong role="status">请在高级设置填写模型单价，否则未计价模型的受限请求将暂停。</strong>
          : <small>未填模型单价，暂时无法估算费用。</small>}
        {' '}<button type="button" className="luna-mini-link-btn luna-budget-limit-shortcut"
          aria-controls="luna-budget-advanced" onClick={() => {
            if (!advanced.current) return;
            advanced.current.open = true;
            advanced.current.querySelector<HTMLInputElement>('[aria-label="次数上限"]')?.focus();
          }}>设置次数上限</button>
      </span> : (!value.inputPrice || !value.outputPrice) &&
        <small>{value.inputPrice ? '输出' : '输入'}单价为 0，该部分费用按 0 元估算。</small>}
      <label><input type="checkbox" checked={value.includeChat}
        onChange={e => change({ ...value, includeChat: e.currentTarget.checked })} />达到上限时也暂停手动 API 聊天</label>
      <small>任一上限触发时暂停受限请求，本地陪伴继续。费用仅为估算，无法保证服务商账单上限。</small>
    </div>
    <details ref={advanced} id="luna-budget-advanced" className="guide-more luna-budget-advanced">
      <summary>高级设置 · 模型单价 · {caps || '次数和 Token 不限'}</summary>
      <div className="luna-form-stack">
        <div className="luna-remark-numbers luna-budget-prices">
          {field('inputPrice', '输入单价', '元 / 百万 Token', true)}
          {field('outputPrice', '输出单价', '元 / 百万 Token', true)}
        </div>
        <span className="luna-hint">按人民币填写当前模型每百万 Token 的价格。备用模型单独计价，改价只影响后续估算。</span>
        <div className="luna-remark-numbers">
          {field('dailyCalls', '次数上限', '次 / 天')}
          {field('dailyTokens', '用量上限', 'Token / 天')}
        </div>
        <span className="luna-hint">次数和用量各自填 0 表示不限。用量按输入和输出合计，10 万 Token 填 100000。</span>
      </div>
    </details>
    <details>
      <summary>费用和用量如何估算？</summary>
      <p className="luna-hint">Gemini API 和兼容接口共用账本，每天本机零点重新累计。API 费用与 Plus 订阅分别计算。未勾选暂停聊天时，手动 API 聊天仍会计入用量。</p>
      <p className="luna-hint">发出前预估用量。手账预留 1024 个输出 Token，聊天以及 Gemini 和已识别推理模型的吐槽预留 512 个，其余吐槽预留 128 个。收到回复后优先按接口返回用量核算，失败或中断也占用预留量。图片、推理和缓存计费可能产生偏差。</p>
    </details>
  </section>;
}

export function RemarkSettings({ tab, open, speak, setSpeak, value = defaultRemarks, change, provider, budget, changeBudget }: {
  tab: 'speech' | 'privacy' | 'budget' | 'storage';
  open: (tab: 'speech' | 'privacy' | 'budget' | 'storage' | 'provider' | 'work') => void;
  speak: boolean;
  setSpeak: (speak: boolean) => void;
  value: RemarkPreferences;
  change: (next: RemarkPreferences) => void;
  provider: ProviderKind;
  budget: ApiBudget;
  changeBudget: (budget: ApiBudget) => void;
}) {
  const update = (patch: Partial<RemarkPreferences>) => change({ ...value, ...patch });
  const field = (key: 'minSeconds'|'maxSeconds'|'hourly'|'chance'|'duration'|'follow', name: string,
    unit = '%', min = 0, max = 100) => <NumberField name={name} unit={unit} n={value[key]} min={min} max={max}
      set={n => update({ [key]: n })} />;
  const toggle = (key: 'work'|'readCodexSteps'|'readCodexGoals'|'shareCodexContext'|'shareCodexSteps'|'scenes'|'readCodex'|'readAntigravity'|'shareWork'|'shareMedia'|'shareGame',
    label: string, reason?: string) => <label><input type="checkbox" checked={!!value[key]} disabled={!!reason && !value[key]}
      aria-describedby={reason}
      onChange={e => update({ [key]: e.currentTarget.checked })} />{label}</label>;
  const enabled = value.online && provider !== 'offline';
  const api = isApi(provider);
  if (tab === 'budget') return <div className="luna-form-stack luna-remark-settings">
    <Budget value={budget} change={changeBudget} />
  </div>;
  if (tab === 'storage') return <div className="luna-form-stack luna-remark-settings">
    <RemarkStorage value={value} change={next => change({ ...value, ...next })} />
  </div>;
  if (tab === 'speech') return <div className="luna-form-stack luna-remark-settings">
    <section className="luna-subcard">
      <label className="luna-switch-row">主动说话（本地与 AI）
        <input id="luna-motion-lines" type="checkbox" checked={speak}
          onChange={e => setSpeak(e.currentTarget.checked)} />
      </label>
      <span className="luna-hint">关闭总开关也会停止工作点评。露娜在间隔内随机找机会开口，忙时跳过。追话是说完后再接一句的机会。手选神情、红茶和舒肩配本地短句，不占主动次数。</span>
      <details className="guide-more"><summary>高级设置 · 精确间隔、气泡和追话</summary>
      <div className="luna-remark-numbers">{field('minSeconds', '最短间隔', '秒', 5, 86400)}
        {field('maxSeconds', '最长间隔', '秒', 5, 86400)}{field('duration', '气泡停留', '秒', 2, 60)}</div>
      <div className="luna-remark-numbers">
        {field('follow', '追话概率')}
        <label><input type="checkbox" checked={value.hourly === -1}
          onChange={e => update({ hourly: e.currentTarget.checked ? -1 : 12 })} />每小时不限次数</label>
        {value.hourly !== -1 && field('hourly', '每小时上限', '次', 1, 720)}
      </div></details>
    </section>
    <section className="luna-subcard luna-online-options">
      <label className="luna-switch-row">AI 吐槽 · {providerNames[provider]}
        <input id="luna-online-remarks" type="checkbox" checked={enabled} disabled={provider === 'offline'} aria-describedby="luna-online-hint"
          onChange={event => update({ online: event.currentTarget.checked })} />
      </label>
      <span className="luna-hint" id="luna-online-hint">{provider === 'offline' ? '当前为离线陪伴。先在「智能引擎」选择在线引擎，才能开启 AI 吐槽。'
        : !speak ? '可先设置 AI 吐槽。打开上方「主动说话」后，露娜才会开口。'
        : enabled ? '在线生成可能消耗额度。右键「说句话」优先尝试 AI，失败时用本地台词。'
        : '关闭 AI 吐槽后只说本地台词，保留节奏和分享选择，暂停发送点评资料。'}</span>
      <div className="luna-remark-numbers">
        <label>策略<select className="luna-input" value={value.mode}
          onChange={e => update({ mode: e.target.value as RemarkPreferences['mode'] })}>
          <option value="local">本地优先</option><option value="mixed">智能混合</option><option value="ai">AI 优先</option>
        </select></label>
        <label>吐槽篇幅<select className="luna-input" value={value.length ?? 'expansive'}
          onChange={e => update({ length: e.target.value as RemarkPreferences['length'] })}>
          <option value="short">简短（1 句，约 25～45 字）</option>
          <option value="medium">适中（推荐，1～2 句，约 40～65 字）</option>
          <option value="expansive">舒展（1～3 句，约 55～115 字）</option>
        </select></label>
        {field('chance', 'AI 占比')}
      </div>
      <div className="luna-hint luna-length-preview" aria-label="三档篇幅示例">
        <div><strong>简短示例</strong>：刚泡好的红茶冒着热气，先停下来喝一口吧。</div>
        <div><strong>适中示例</strong>：你盯着屏幕好一会儿了，先歇口气吧。红茶我都温好了，可别放凉了才想起来。</div>
        <div><strong>舒展示例</strong>：窗外的光影都挪了半格，你倒还一动不动地守在桌前。手头的事一时半会儿跑不掉，不如先靠在椅背上松松肩，陪我喝半杯热茶再继续吧。</div>
      </div>
      <span className="luna-hint">AI 占比是尝试在线生成的概率。智能混合按所填概率尝试，本地优先降至四分之一，AI 优先还会尝试替换日常闲聊。填 0 不影响本地台词。</span>
      <span className="luna-hint">日常、工作和娱乐统一跟随当前聊天模型。备用顺序与权限在「智能引擎」单独设置。</span>
      {toggle('work', 'AI 工作点评（需开启「工作陪伴」里的任务提醒）')}
      {value.work && <>
        <span className="luna-hint">每款工具单独选。勾选后改为按事件点评，全部不选则沿用读手账时的随机间隔。</span>
        {(['codexEvents', 'antigravityEvents'] as const).map(key => {
          const codex = key === 'codexEvents';
          const chosen = value[key] ?? [];
          return <div key={key}>
            <strong className="luna-label">{codex ? 'Codex' : 'Antigravity'}</strong>
            <div className="luna-remark-numbers">
              {(['prompt', 'step', 'result'] as const).map(trigger => <label key={trigger}>
                <input type="checkbox" checked={chosen.includes(trigger)}
                  onChange={e => update({ [key]: e.currentTarget.checked ?
                    [...chosen, trigger] : chosen.filter(k => k !== trigger) })} />
                {trigger === 'prompt' ? (codex ? '新提示词' : '新任务或手填简述') :
                  trigger === 'step' ? (codex ? '公开进展消息' : '工作状态更新') : '本轮结果'}
              </label>)}
            </div>
          </div>;
        })}
        <span className="luna-hint">勾选的事件每次尝试一次，无需等随机间隔。连续更新只取最新一条。AI 占比为 0 时暂停，仍受每小时上限、免打扰和 API 预算限制。</span>
        <span className="luna-hint">默认只点评状态。要聊具体内容，请在「资料权限」分别允许本机提取和发给 AI。Antigravity 桥接不提供原文。</span>
      </>}
      {toggle('scenes', '听歌、观影和游戏时允许 AI 点评')}
      <span className="luna-hint">默认仅发送场景和固定提示，不附带聊天记录、截图或私人称呼。更换服务后将暂停资料分享和后台 AI，保留已有选择。</span>
      <div className="manor-links">
        <button type="button" className="luna-mini-link-btn" onClick={() => open('work')}>工作陪伴</button>
        <button type="button" className="luna-mini-link-btn" onClick={() => open('provider')}>智能引擎</button>
        <button type="button" className="luna-mini-link-btn" onClick={() => open('privacy')}>资料权限</button>
        <button type="button" className="luna-mini-link-btn" onClick={() => open('budget')}>用量与预算</button>
        <button type="button" className="luna-mini-link-btn" onClick={() => open('storage')}>吐槽记录</button>
      </div>
    </section>
  </div>;
  const noCodex = !value.readCodex && !value.readCodexSteps;
  const sharedReason = !api ? '请先在「智能引擎」选择 Gemini API 或兼容接口。'
    : !enabled ? '请先在「主动说话」开启 AI 吐槽。' : '';
  const workBlocked = sharedReason ? 'luna-share-hint' : !value.work ? 'luna-work-hint' : undefined;
  const mediaBlocked = sharedReason ? 'luna-share-hint' : !value.scenes ? 'luna-media-hint' : undefined;
  const needBrief = !value.readCodex && !value.readAntigravity;
  const needContext = !((value.readCodex && value.shareWork) || (value.readCodexSteps && value.shareCodexSteps));
  return <div className="luna-form-stack luna-remark-settings">
    <button type="button" className="luna-mini-link-btn" onClick={() => open('speech')}>前往「主动说话」调整节奏与 AI 吐槽</button>
    <section className="luna-subcard">
      <strong className="luna-label">本机任务感知</strong>
      {toggle('readCodex', '提取 Codex 新任务首段中的简短提示')}
      {toggle('readCodexSteps', '提取 Codex 新任务中公开进展消息的首行')}
      {toggle('readCodexGoals', '在多行说明中寻找本轮目标与进展', noCodex ? 'luna-goals-hint' : undefined)}
      <span className="luna-hint" id="luna-goals-hint">{noCodex ? '先勾选上面任一项 Codex 提取，才能查找多行内容。'
        : '多行目标仅在内存中保留，最长 30 分钟，进展 2 分钟，收尾后最多再留 30 秒。用于点评还需勾选下方「结合本轮内容」。'}</span>
      {toggle('readAntigravity', '允许我在「工作陪伴」手动分享 Antigravity 本轮简述')}
      <span className="luna-hint">同时需要开启对应工作状态。只在能确认任务归属时提取，过滤疑似密钥、路径与代码。默认只取首行，最多 96 字，保留两分钟。过滤可能遗漏敏感信息。</span>
      <strong className="luna-label">允许发给 AI 点评的附加资料</strong>
      <span className="luna-hint" id="luna-share-hint">{sharedReason
        ? sharedReason + '暂停期间仍可取消已有勾选。'
        : '工作和娱乐资料分开发送，请勿分享机密。关闭 AI 吐槽会保留勾选，暂停发送。'}</span>
      {!sharedReason && !value.work && <span className="luna-hint" id="luna-work-hint">工作资料需先在「主动说话」开启「AI 工作点评」。</span>}
      {toggle('shareWork', '本轮工作简述', workBlocked ?? (needBrief ? 'luna-brief-hint' : undefined))}
      {!workBlocked && needBrief && <span className="luna-hint" id="luna-brief-hint">先在上方允许提取 Codex 首段或手动分享 Antigravity 简述。</span>}
      {toggle('shareCodexSteps', 'Codex 公开进展摘要（默认仅在进展触发时发送）',
        workBlocked ?? (!value.readCodexSteps ? 'luna-progress-hint' : undefined))}
      {!workBlocked && !value.readCodexSteps && <span className="luna-hint" id="luna-progress-hint">先在上方允许提取 Codex 公开进展消息。</span>}
      {toggle('shareCodexContext', '结合本轮内容点评进展和结果', workBlocked ?? (needContext ? 'luna-context-hint' : undefined))}
      {!workBlocked && <span className="luna-hint" id="luna-context-hint">{needContext
        ? '先允许提取并分享 Codex 首段简述或公开进展。仅分享 Antigravity 简述无法开启。'
        : '只使用已授权的 Codex 摘要，收尾后在内存中最多保留 30 秒。'}</span>}
      {!sharedReason && !value.scenes && <span className="luna-hint" id="luna-media-hint">娱乐资料需先在「主动说话」允许听歌、观影和游戏时的 AI 点评。</span>}
      {toggle('shareMedia', '歌名、歌手和视频标题（还需开启娱乐陪伴中的标题读取）', mediaBlocked)}
      {toggle('shareGame', '指定游戏的显示名', mediaBlocked)}
    </section>
  </div>;
}
