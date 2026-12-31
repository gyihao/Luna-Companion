// SPDX-License-Identifier: MPL-2.0
import { compatibleEndpoint } from '../../shared/endpoint';
import type { ChatRequest, LunaSettings } from '../../shared/types';

// Resolve the same local prerequisites before reserving a generation and
// when constructing its request. These helpers never contact the service.
export function compatibleRequest(cfg: LunaSettings['openaiCompat'], req: ChatRequest) {
  const { baseUrl, local } = compatibleEndpoint(cfg.baseUrl, cfg.preset);
  const model = (req.model || cfg.model || '').trim();
  if (!model) throw new Error('请先在设置里填写模型名称。');
  const apiKey = cfg.apiKey.trim();
  if (!local && !apiKey) throw new Error('请先在设置里填写对应服务的 API Key。');
  if (/[^\x20-\x7e]/.test(apiKey)) throw new Error('请检查 API Key 格式。');
  return { baseUrl, local, model, apiKey };
}

export function geminiRequest(cfg: LunaSettings['gemini'], req: ChatRequest) {
  const apiKey = cfg.apiKey.trim();
  if (!apiKey) throw new Error('尚未填写 Gemini API Key，请先在设置中配置。');
  if (/[^\x20-\x7e]/.test(apiKey)) throw new Error('请检查 API Key 格式。');
  const model = (req.model ?? cfg.model ?? '').trim();
  if (!model) throw new Error('请先在设置里填写 Gemini 模型名称。');
  return { model, apiKey };
}
