// SPDX-License-Identifier: MPL-2.0
import { useEffect, useRef, useState } from 'react';
import {
  geminiThinkingLevels, type GeminiThinkingLevel, type LunaSettings, type ModelCatalog,
} from '../../shared/types';

type Props = {
  draft: LunaSettings;
  onChange: (patch: Partial<LunaSettings>) => void;
  suggest: (model: string) => void;
};

const levels: Record<GeminiThinkingLevel, string> = {
  minimal: '极低 · Minimal', low: '低 · Low', medium: '中 · Medium', high: '高 · High', xhigh: '极高 · XHigh',
};

export function ModelPicker({ draft, onChange, suggest }: Props) {
  const { activeProvider, agyCli, gemini, openaiCompat } = draft;
  const agy = activeProvider === 'agy-cli';
  const direct = activeProvider === 'gemini-api';
  const current = (agy ? agyCli : direct ? gemini : openaiCompat).model;
  const allowed = direct ? geminiThinkingLevels(current) : [];
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [manual, setManual] = useState(false);
  const [filter, setFilter] = useState('');
  const request = useRef(0);

  // Discard late queries after the endpoint, key, CLI path or provider changes.
  const endpoint = agy ? agyCli.binaryPath : direct ? '' : openaiCompat.baseUrl;
  const config = agy ? undefined : direct ? gemini : openaiCompat;
  const preset = activeProvider === 'openai-compat' ? openaiCompat.preset : '';
  useEffect(() => {
    setCatalog(null);
    setLoading(false);
    setFilter('');
    return () => { request.current++; };
  }, [activeProvider, endpoint, config?.apiKey, config?.hasApiKey, config?.apiKeyLocked, preset,
    draft.engines?.currentId, draft.engines?.revision]);
  useEffect(() => {
    request.current++;
    setLoading(false);
  }, [current]);

  async function refresh() {
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await window.luna.listModels(draft);
      if (id !== request.current) return;
      setCatalog(result);
      setFilter('');
      if (result.models.length) {
        setManual(false);
        if (
          activeProvider === 'openai-compat' &&
          current === 'local-model' &&
          !result.models.some(m => m.id === current)
        ) {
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
  }

  function select(model: string) {
    if (model === current) return;
    if (agy) onChange({ agyCli: { ...agyCli, model } });
    else if (direct) onChange({ gemini: { ...gemini, model, thinkingLevel: undefined } });
    else onChange({ openaiCompat: { ...openaiCompat, model } });
  }

  const models = catalog?.models ?? [];
  const selected = models.find(m => m.id === current);
  const term = filter.trim().toLowerCase();
  const matches = models.filter(m => (m.label + ' ' + m.id).toLowerCase().includes(term));
  const id = manual ? 'luna-model-id' : 'luna-model-list';

  return (
    <div className="luna-subcard luna-model-picker">
      <div className="luna-status-row">
        <label className="luna-label" htmlFor={id}>对话模型</label>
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
        {manual ? (
          <input type="text" className="luna-input" id={id} spellCheck={false}
            value={current} placeholder={agy ? '留空使用账号默认模型' : '输入模型 ID'}
            onChange={e => select(e.target.value)} />
        ) : (
          <select className="luna-input" id={id} value={current}
            onChange={e => { select(e.target.value); setFilter(''); }}>
            <option value="" disabled={!agy}>
              {agy ? '使用 Antigravity 默认模型' : models.length ? '选择模型' : '请先获取模型或手填 ID'}
            </option>
            {current && (!selected || !matches.includes(selected)) &&
              <option value={current}>{selected?.label || current}（当前）</option>}
            {matches.map(model => (
              <option key={model.id} value={model.id}>{model.label}</option>
            ))}
            {term && !matches.length && <option disabled>没有匹配的模型</option>}
          </select>
        )}
        <button type="button" id="luna-model-fetch" className="luna-secondary-btn"
          onClick={refresh} disabled={loading}>
          {loading ? '获取中…' : models.length ? '刷新列表' : '获取模型'}
        </button>
      </div>
      <div className="luna-hint" role="status">
        {!manual && current && <div className="luna-model-value">模型 ID　<code>{current}</code></div>}
        {loading ? '正在查询当前引擎…' : catalog?.detail || '点「获取模型」才会查询列表，查询不会发起对话。'}
        {models.length > 0 && (agy ? '。直接选择含所需强度的条目。' : '。部分模型可能不支持对话。')}
      </div>
      {allowed.length > 0 && (
        <div className="luna-field">
          <label className="luna-label" htmlFor="luna-model-effort">思考强度</label>
          <select className="luna-input" id="luna-model-effort" value={gemini.thinkingLevel ?? ''}
            onChange={e => onChange({ gemini: {
              ...gemini, thinkingLevel: allowed.find(level => level === e.target.value),
            } })}>
            <option value="">使用模型默认值</option>
            {allowed.map(level => <option key={level} value={level}>{levels[level]}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}
