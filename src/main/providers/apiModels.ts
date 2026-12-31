// SPDX-License-Identifier: MPL-2.0
import { GoogleGenAI, type Model } from '@google/genai';
import type { LunaSettings, ModelCatalog } from '../../shared/types';
import { compatibleEndpoint } from '../../shared/endpoint';
import { geminiHttp } from './gemini-http';
import { responseJson } from './response';

const TIMEOUT_MS = 8000;
const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const LIMIT = PAGE_SIZE * MAX_PAGES;

function empty(detail: string): ModelCatalog {
  return { models: [], detail };
}

function failure(status?: unknown): ModelCatalog {
  if (status === 401 || status === 403) return empty('无法访问模型列表，请检查密钥和权限');
  if (status === 404) return empty('未找到模型列表接口，请检查服务地址');
  if (status === 429) return empty('模型列表请求过于频繁，请稍后再试');
  return empty('无法获取模型列表，请检查服务地址和连接');
}

// Keep only the two fields consumed by the picker. Do not forward arbitrary
// API response objects, diagnostics or echoed credentials to the renderer.
function choices(apiKey: string) {
  const items = new Map<string, string>();
  const clean = (value: unknown) => {
    if (typeof value !== 'string' || value.length > 256 || /[\p{Cc}\p{Cf}]/u.test(value)) return '';
    const text = value.trim();
    return text === apiKey || (apiKey.length >= 8 && text.includes(apiKey)) ? '' : text;
  };
  return {
    add(raw: unknown, name: unknown) {
      const id = clean(raw);
      if (id && !items.has(id)) items.set(id, clean(name) || id);
    },
    result(limited: boolean): ModelCatalog {
      const models = Array.from(items, ([id, label]) => ({ id, label }));
      const detail = models.length ? `已读取 ${models.length} 个模型` : '未找到可选模型';
      return { models, detail: detail + (limited ? '，仅查看了部分列表' : '') };
    },
  };
}

function canChat(model: Model) {
  // The installed SDK normalizes supportedGenerationMethods to supportedActions.
  // Some specialized output models also advertise generateContent.
  if (!model || typeof model.name !== 'string' ||
      /(?:^|[-/])(?:embedding|tts|image|audio|live|imagen|veo)(?:[-.]|$)/i.test(model.name)) return false;
  const actions = model.supportedActions;
  return actions === undefined || (Array.isArray(actions) && actions.some(
    action => ['generateContent', 'streamGenerateContent', 'createInteraction'].includes(action),
  ));
}

async function geminiModels(apiKey: string, signal: AbortSignal): Promise<ModelCatalog> {
  if (!apiKey) return empty('请先填写 Gemini API Key');
  const ai = new GoogleGenAI({
    apiKey, enterprise: false,
    httpOptions: geminiHttp(TIMEOUT_MS),
  });
  const pager = await ai.models.list({ config: { pageSize: PAGE_SIZE, abortSignal: signal } });
  const list = choices(apiKey);
  let page = pager.page;
  for (let n = 1; ; n++) {
    for (const model of page.slice(0, PAGE_SIZE)) {
      if (canChat(model)) list.add(model.name?.replace(/^models\//, ''), model.displayName);
    }
    if (page.length > PAGE_SIZE) return list.result(true);
    if (!pager.hasNextPage()) return list.result(false);
    if (n >= MAX_PAGES) return list.result(true);
    signal.throwIfAborted();
    page = await pager.nextPage();
  }
}

async function compatibleModels(cfg: LunaSettings['openaiCompat'], signal: AbortSignal): Promise<ModelCatalog> {
  let parsed;
  try { parsed = compatibleEndpoint(cfg.baseUrl, cfg.preset); }
  catch (error) { return empty(error instanceof Error ? error.message : '请填写完整的服务地址'); }
  const { baseUrl, local } = parsed;
  const apiKey = cfg.apiKey.trim();
  if (!local && !apiKey) return empty('请先填写对应服务的 API Key');
  const res = await fetch(baseUrl + '/models', {
    method: 'GET', redirect: 'error', signal,
    headers: apiKey ? { Authorization: 'Bearer ' + apiKey } : {},
  });
  if (!res.ok) {
    void res.body?.cancel().catch(() => {});
    return failure(res.status);
  }
  const body = await responseJson(res) as {
    data?: Array<{ id?: unknown; display_name?: unknown; name?: unknown }>;
    has_more?: boolean;
    error?: unknown;
  } | null;
  signal.throwIfAborted();
  if (!Array.isArray(body?.data) || body.error) return empty('无法识别服务返回的模型列表');
  const list = choices(apiKey);
  for (const row of body.data.slice(0, LIMIT)) {
    if (row) list.add(row.id, row.display_name ?? row.name);
  }
  return list.result(body.data.length > LIMIT || body.has_more === true);
}

// Only called on explicit refresh. All reads use the supplied draft.
export async function listApiModels(draft: LunaSettings): Promise<ModelCatalog> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    if (draft.activeProvider === 'gemini-api')
      return await geminiModels(draft.gemini.apiKey.trim(), controller.signal);
    if (draft.activeProvider === 'openai-compat')
      return await compatibleModels(draft.openaiCompat, controller.signal);
    return empty('当前引擎不使用 API 模型列表');
  } catch (error) {
    if (controller.signal.aborted || (error instanceof Error && /^(Abort|Timeout)Error$/.test(error.name)))
      return empty('读取模型列表超时，请稍后再试');
    return failure((error as { status?: unknown } | null)?.status);
  } finally {
    clearTimeout(timer);
  }
}
