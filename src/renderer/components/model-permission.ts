// SPDX-License-Identifier: MPL-2.0
import { usableEndpoint, type CompatConfig } from '../../shared/engines';
import type { LunaSettings } from '../../shared/types';

export function endpointIssue(config: CompatConfig) {
  if (config.apiKeyLocked) return '密钥无法解密，请重新填写。';
  if (!config.baseUrl.trim()) return '请填写接口地址。';
  if (!config.model.trim()) return '请填写模型 ID。';
  if (usableEndpoint(config)) return '';
  if (usableEndpoint({ ...config, hasApiKey: true })) return '这个地址需要 API Key。';
  return '远程接口请使用 HTTPS，本机可用 HTTP。请去掉账号、密钥、查询参数和锚点。';
}

// Never display the typed key or a raw endpoint, and never probe a provider
// to decide whether to enable it.
export function modelPermission(_saved: LunaSettings, draft: LunaSettings) {
  const unavailable = (reason: string) => ({ label: '', reason });
  if (draft.activeProvider === 'offline' || draft.activeProvider === 'agy-cli') {
    const name = draft.activeProvider === 'offline' ? '离线陪伴' : 'Antigravity 对话';
    return unavailable('当前为' + name + '。需要 AI 判断或分享记忆时，请先选用 Gemini API 或兼容接口。');
  }
  if (draft.activeProvider === 'gemini-api') {
    const { model, apiKey, hasApiKey, apiKeyLocked } = draft.gemini;
    if (apiKeyLocked) return unavailable('Gemini 密钥无法解密，请重新填写。');
    if (!model.trim()) return unavailable('请先选择 Gemini 模型。');
    if (!apiKey.trim() && !hasApiKey) return unavailable('请先填写 Gemini API Key。');
    return { label: 'Gemini · ' + model, reason: '' };
  }
  const config = draft.openaiCompat;
  const issue = endpointIssue(config);
  if (issue) return unavailable(issue);
  return { label: new URL(config.baseUrl).origin + ' · ' + config.model, reason: '' };
}
