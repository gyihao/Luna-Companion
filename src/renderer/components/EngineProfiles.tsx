// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import {
  normalizeEngines, purposes, sameCompatTarget, selectProfile, usableEndpoint,
  type CompatConfig, type CompatProfile, type EnginePurpose,
} from '../../shared/engines';
import { channels } from '../../shared/remark-routing';
import {
  OPENAI_PRESETS, type LunaSettings, type ModelCatalog, type OpenAIPresetId,
} from '../../shared/types';
import { NumberField } from './RemarkSettings';
import { endpointIssue } from './model-permission';

const purposesText: Record<EnginePurpose, string> = {
  chat: '纯文字聊天', remarks: '主动陪伴', diary: '日记', memory: '记忆整理',
};
const labels = { daily: '日常', work: '工作', media: '娱乐' };
const providers = { 'openai-compat': '兼容接口', 'gemini-api': 'Gemini', 'agy-cli': 'Antigravity', follow: '跟随聊天' };

function ProfileCard({
  p, index, total, saved, draft, engines, update, edit, move, remove, selectAsCurrent, suggest,
}: {
  p: CompatProfile;
  index: number;
  total: number;
  saved: LunaSettings;
  draft: LunaSettings;
  engines: ReturnType<typeof normalizeEngines>;
  update: (patch: Partial<CompatProfile>) => void;
  edit: (patch: Partial<CompatConfig>) => void;
  move: (index: number, step: number) => void;
  remove: () => void;
  selectAsCurrent: () => void;
  suggest: (model: string) => void;
}) {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [manual, setManual] = useState(false);
  const [filter, setFilter] = useState('');
  const request = useRef(0);

  useEffect(() => {
    setCatalog(null);
    setLoading(false);
    setFilter('');
    return () => { request.current++; };
  }, [p.id, p.config.baseUrl, p.config.apiKey, p.config.hasApiKey, p.config.apiKeyLocked,
    p.config.preset, engines.revision, engines.currentId, draft.activeProvider]);
  useEffect(() => {
    request.current++;
    setLoading(false);
  }, [p.config.model]);

  const applyPreset = (preset: OpenAIPresetId) => {
    if (preset === 'custom') {
      edit({ preset: 'custom' });
      return;
    }
    const spec = OPENAI_PRESETS[preset];
    const sameUrl = spec.baseUrl === p.config.baseUrl;
    edit({
      preset,
      baseUrl: spec.baseUrl,
      model: spec.defaultModel,
      ...(sameUrl ? {} : { apiKey: '', hasApiKey: false, apiKeyLocked: false }),
    });
  };

  const refreshModels = async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const probeDraft: LunaSettings = {
        ...draft,
        activeProvider: 'openai-compat',
        openaiCompat: p.config,
        engines: { ...engines, currentId: p.id },
      };
      const result = await window.luna.listModels(probeDraft);
      if (id !== request.current) return;
      setCatalog(result);
      setFilter('');
      if (result.models.length) {
        setManual(false);
        const cur = p.config.model.trim();
        if ((!cur || cur === 'local-model') && !result.models.some(m => m.id === cur)) {
          const preferred =
            result.models.find(m => !/(?:^|[-/_])embed(?:ding)?(?:[-._/]|$)/i.test(m.id)) ?? result.models[0];
          suggest(preferred.id);
        }
      }
    } catch {
      if (id === request.current) setCatalog({ models: [], detail: '未能获取模型列表，可手填模型 ID' });
    } finally {
      if (id === request.current) setLoading(false);
    }
  };

  const previous = saved.engines?.profiles.find(item => item.id === p.id);
  const ready = previous && sameCompatTarget(previous.config, p.config) && usableEndpoint(p.config) &&
    previous.config.hasApiKey === p.config.hasApiKey;

  const models = catalog?.models ?? [];
  const current = p.config.model;
  const selected = models.find(m => m.id === current);
  const term = filter.trim().toLowerCase();
  const matches = models.filter(m => (m.label + ' ' + m.id).toLowerCase().includes(term));

  return (
    <section className="luna-subcard luna-engine-profile">
      <div className="luna-remark-numbers">
        <strong className="luna-label">接口 {index + 1}</strong>
        <button type="button" className="luna-mini-link-btn" onClick={() => move(index, -1)} disabled={!index}>上移</button>
        <button type="button" className="luna-mini-link-btn" onClick={() => move(index, 1)} disabled={index === total - 1}>下移</button>
        <button type="button" className="luna-mini-link-btn" disabled={!usableEndpoint(p.config)}
          onClick={selectAsCurrent}>换为当前</button>
        <button type="button" className="luna-mini-link-btn" onClick={remove}>移除</button>
      </div>
      <div className="luna-field">
        <span className="luna-label">快捷服务预设</span>
        <div className="luna-preset-row">
          {(['deepseek', 'openai', 'ollama', 'lmstudio', 'custom'] as OpenAIPresetId[]).map(preset => (
            <button
              key={preset}
              type="button"
              className={`luna-pill-option ${p.config.preset === preset ? 'is-active' : ''}`}
              onClick={() => applyPreset(preset)}
            >
              {preset === 'custom' ? '自定义' : OPENAI_PRESETS[preset].label}
            </button>
          ))}
        </div>
      </div>
      <label className="luna-field">接口地址
        <input className="luna-input" value={p.config.baseUrl} placeholder="https://…/v1 或本机地址"
          onChange={e => edit({ baseUrl: e.target.value, apiKey: '', hasApiKey: false, apiKeyLocked: false })} />
      </label>
      <div className="luna-field">
        <div className="luna-status-row">
          <span className="luna-label">对话模型</span>
          <button type="button" className="luna-mini-link-btn" onClick={() => {
            request.current++;
            setLoading(false);
            setManual(!manual);
          }}>
            {manual ? '从列表选择' : '手填 ID'}
          </button>
        </div>
        {!manual && models.length > 12 && (
          <input type="search" className="luna-input" aria-label="筛选模型" placeholder="按名称或 ID 筛选"
            value={filter} onChange={e => setFilter(e.target.value)} />
        )}
        <div className="luna-model-row">
          {manual || models.length === 0 ? (
            <input className="luna-input" value={current} maxLength={160} placeholder="输入模型 ID 或点右侧获取模型"
              onChange={e => edit({ model: e.target.value })} />
          ) : (
            <select className="luna-input" value={current}
              onChange={e => { edit({ model: e.target.value }); setFilter(''); }}>
              <option value="" disabled>选择模型</option>
              {current && (!selected || !matches.includes(selected)) &&
                <option value={current}>{selected?.label || current}（当前）</option>}
              {matches.map(model => (
                <option key={model.id} value={model.id}>{model.label}</option>
              ))}
              {term && !matches.length && <option disabled>没有匹配的模型</option>}
            </select>
          )}
          <button type="button" className="luna-secondary-btn" onClick={refreshModels}
            disabled={loading || !p.config.baseUrl.trim()}>
            {loading ? '获取中…' : models.length ? '刷新列表' : '获取模型'}
          </button>
        </div>
        {catalog?.detail && <span className="luna-hint" role="status">{catalog.detail}</span>}
      </div>
      <label className="luna-field">API Key
        <input className="luna-input" type="password" autoComplete="off" value={p.config.apiKey}
          placeholder={p.config.apiKeyLocked ? '密钥无法解密，请重填或清除' : p.config.hasApiKey ? '已加密保存，留空不变' : '本机服务可留空'}
          onChange={e => edit({ apiKey: e.target.value, apiKeyLocked: false })} />
      </label>
      {(p.config.apiKey || p.config.hasApiKey) && <button type="button" className="luna-mini-link-btn"
        onClick={() => edit({ apiKey: '', hasApiKey: false, apiKeyLocked: false })}>清除密钥</button>}
      <div className="luna-remark-numbers">
        {(['inputPrice', 'outputPrice'] as const).map(key => <NumberField key={key}
          name={key === 'inputPrice' ? '输入' : '输出'} n={p[key]} budget decimal max={1e12} unit="元 / 百万 Token"
          set={n => update({ [key]: n })} />)}
      </div>
      <div className="luna-remark-numbers">
        {purposes.filter(purpose => purpose !== 'memory' || p.allow.includes(purpose)).map(purpose => <label key={purpose}>
          <input type="checkbox" checked={p.allow.includes(purpose)} disabled={!ready && !p.allow.includes(purpose)}
            onChange={e => update({ allow: e.target.checked ? [...p.allow, purpose] : p.allow.filter(k => k !== purpose) })} />
          {purposesText[purpose]}{purpose === 'memory' && '（未使用，可撤销）'}
        </label>)}
      </div>
      {!ready && <span className="luna-hint">{endpointIssue(p.config) || '配置尚未保存。请保存后重新打开设置，再选备用用途。'}</span>}
    </section>
  );
}

export function EngineProfiles({ saved, draft, change, suggest }: {
  saved: LunaSettings; draft: LunaSettings; change: (settings: LunaSettings) => void;
  suggest: (model: string, profileId: string) => void;
}) {
  const engines = normalizeEngines(draft.engines);
  const { profiles, legacy } = engines;
  const replace = (items: CompatProfile[]) => change({ ...draft, engines: { ...engines, profiles: items } });
  const move = (index: number, step: number) => {
    const next = profiles.slice();
    next.splice(index + step, 0, ...next.splice(index, 1));
    replace(next);
  };
  const add = () => replace([...profiles, {
    id: crypto.randomUUID(), allow: [], inputPrice: 0, outputPrice: 0,
    config: {
      preset: 'deepseek',
      model: OPENAI_PRESETS.deepseek.defaultModel,
      apiKey: '',
      baseUrl: OPENAI_PRESETS.deepseek.baseUrl,
    },
  }]);
  return <div className="luna-subcard luna-engines">
    <div className="luna-status-row">
      <strong className="luna-label">其他兼容接口与备用顺序</strong>
      <button className="luna-mini-link-btn" type="button" onClick={add}>添加兼容接口</button>
    </div>
    <span className="luna-hint">可将其他接口换为当前模型，原兼容接口会留在列表中。先保存地址、型号和密钥，再逐项允许备用。离线陪伴和 Antigravity 均不自动切换备用。</span>
    {profiles.length > 0 && <span className="luna-hint">主模型未能回复时，按顺序尝试已授权的接口，每次请求单独计费。聊天只发本次文字，带图时跳过。陪伴只请求普通搭话或行为选择。日记备用只写一句心愿。备用模型不接收历史和共同记忆。</span>}
    {profiles.map((p, index) => (
      <ProfileCard
        key={p.id}
        p={p}
        index={index}
        total={profiles.length}
        saved={saved}
        draft={draft}
        engines={engines}
        update={patch => replace(profiles.map(item => item.id === p.id ? { ...item, ...patch } : item))}
        edit={patch => replace(profiles.map(item => item.id === p.id ? { ...item, config: { ...p.config, ...patch },
          ...(patch.baseUrl !== undefined && patch.baseUrl !== p.config.baseUrl && { inputPrice: 0, outputPrice: 0 }),
          allow: [] } : item))}
        suggest={model => suggest(model, p.id)}
        move={move}
        remove={() => replace(profiles.filter(item => item.id !== p.id))}
        selectAsCurrent={() => change(selectProfile(draft, p.id))}
      />
    ))}
    {legacy && <details className="luna-model-routes">
      <summary>旧版分场景设置 · 仅供查看</summary>
      <p className="luna-hint">已统一为当前模型。以下配置不会自动启用，旧目的地不一致时已暂停 AI 点评。单价依次为输入和输出，按每百万 Token 计算。</p>
      {channels.map(channel => {
        const item = legacy[channel];
        return item && <div key={channel}>{labels[channel]} · {providers[item.provider]} {item.model}
          {item.prices && ' · ' + item.prices.inputPrice + ' / ' + item.prices.outputPrice + ' 元'}
        </div>;
      })}
    </details>}
  </div>;
}
