// SPDX-License-Identifier: MPL-2.0
import { MoodStreamParser, ThinkStreamFilter } from '../../shared/mood';
import { compatibleEndpoint } from '../../shared/endpoint';
import { compatibleRequest } from './request-config';
import { responseJson, responseLines } from './response';
import type {
  ChatProvider,
  ChatProviderResult,
  ChatRequest,
  LunaSettings,
  MoodId,
} from '../../shared/types';

type Report = { prompt_tokens?: number; completion_tokens?: number };
function tokens(report?: Report) {
  const { prompt_tokens: input, completion_tokens: output } = report ?? {};
  return input !== undefined && output !== undefined ? { input, output } : undefined;
}

export class OpenAICompatProvider implements ChatProvider {
  readonly kind = 'openai-compat' as const;

  constructor(private readonly getSettings: () => LunaSettings) {}

  async sendStream(
    req: ChatRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
    onMood?: (mood: MoodId) => void,
  ): Promise<ChatProviderResult> {
    const cfg = this.getSettings().openaiCompat;
    const { baseUrl, local: isLocal, model, apiKey } = compatibleRequest(cfg, req);

    const messages = [
      { role: 'system' as const, content: req.systemPrompt },
      ...req.messages.map((m) => {
        if (m === req.messages.at(-1) && m.role === 'user' && m.imageDataUrl) {
          const parts: Array<
            | { type: 'text'; text: string }
            | { type: 'image_url'; image_url: { url: string } }
          > = [];
          if (m.text.trim()) {
            parts.push({ type: 'text', text: m.text });
          } else {
            parts.push({ type: 'text', text: '请帮我看看这张图片。' });
          }
          parts.push({ type: 'image_url', image_url: { url: m.imageDataUrl } });
          return { role: 'user' as const, content: parts };
        }
        return { role: m.role, content: m.text };
      }),
    ];

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        ...(/^https:\/\/api\.(?:deepseek|openai)\.com(?:\/|$)/i.test(baseUrl)
          ? { stream_options: { include_usage: true } } : {}),
        temperature: 0.75,
      }),
      signal,
    }).catch(() => { throw new Error('网络请求失败，请检查服务地址与连接。'); });

    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error('接口返回异常（状态码 ' + response.status + '），请检查地址、密钥或服务状态。');
    }

    const contentType = response.headers.get('content-type') || '';
    if (/application\/json/i.test(contentType)) {
      const body = await responseJson(response) as {
        usage?: Report;
        error?: unknown;
        choices?: Array<{ message?: { content?: string; reasoning_content?: unknown; reasoning?: unknown } }>;
      } | null;
      if (body?.error) {
        if (isLocal && body.error === 'Model not loaded') throw new Error('本机模型尚未加载，请先加载后重试。');
        throw new Error('接口返回异常，请检查服务地址与模型名称。');
      }
      const message = body?.choices?.[0]?.message;
      const single = message?.content;
      const reasoning = message?.reasoning_content ?? message?.reasoning;
      if (typeof single === 'string' && single.length > 0) {
        const think = new ThinkStreamFilter();
        const parser = new MoodStreamParser();
        const clean = think.push(single) + think.flush();
        if (clean) {
          const parsed = parser.push(clean);
          if (parsed.mood) onMood?.(parsed.mood);
          if (parsed.delta) onDelta(parsed.delta);
        }
        const final = parser.flush();
        if (final.delta) onDelta(final.delta);
        return { fullText: final.fullText, mood: final.mood, reaction: final.reaction, usage: tokens(body?.usage),
          estimatedOutput: Math.ceil((Buffer.byteLength(single, 'utf8') +
            (typeof reasoning === 'string' ? Buffer.byteLength(reasoning, 'utf8') : 0)) / 3) };
      }
      throw new Error('服务未返回有效的流式对话结果。');
    }

    if (!response.body) {
      throw new Error('服务未返回可读的流式响应。');
    }

    const think = new ThinkStreamFilter();
    const parser = new MoodStreamParser();
    let completed = false;
    let outputBytes = 0;
    let usage: ChatProviderResult['usage'];

    for await (const rawLine of responseLines(response)) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      if (payload === '[DONE]') {
        completed = true;
        continue;
      }

      let json: {
        usage?: Report;
        error?: unknown;
        choices?: Array<{
          delta?: { content?: string; reasoning_content?: string; reasoning?: string };
          finish_reason?: string;
        }>;
      };
      try {
        json = JSON.parse(payload);
      } catch {
        continue;
      }
      if (!json || typeof json !== 'object') continue;
      usage = tokens(json.usage) ?? usage;
      const choice = json.choices?.[0];
      if (json.error || choice?.finish_reason === 'error') throw new Error('服务中途停止了回复。');
      if (choice?.finish_reason) completed = true;
      const content = choice?.delta?.content;
      // Count hidden reasoning for the fallback estimate without storing or
      // displaying it. A server usage report always wins.
      const reasoning = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
      if (typeof reasoning === 'string') outputBytes += Buffer.byteLength(reasoning, 'utf8');
      if (typeof content === 'string' && content.length > 0) {
        outputBytes += Buffer.byteLength(content, 'utf8');
        const visible = think.push(content);
        if (visible) {
          const parsed = parser.push(visible);
          if (parsed.mood) onMood?.(parsed.mood);
          if (parsed.delta) onDelta(parsed.delta);
        }
      }
    }

    if (!completed) throw new Error('还未收到完整回复，连接就断开了。');
    const tail = think.flush();
    if (tail) {
      const parsed = parser.push(tail);
      if (parsed.mood) onMood?.(parsed.mood);
      if (parsed.delta) onDelta(parsed.delta);
    }
    const final = parser.flush();
    if (final.delta) {
      onDelta(final.delta);
    }

    return {
      usage,
      estimatedOutput: Math.ceil(outputBytes / 3),
      fullText: final.fullText,
      mood: final.mood,
      reaction: final.reaction,
    };
  }

  async checkHealth(): Promise<{ ok: boolean; detail: string }> {
    const cfg = this.getSettings().openaiCompat;
    let parsed;
    try {
      parsed = compatibleEndpoint(cfg.baseUrl, cfg.preset);
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : '请填写完整的服务地址。' };
    }
    const { baseUrl, local: isLocal } = parsed;

    if (!isLocal && !cfg.apiKey.trim()) {
      return { ok: false, detail: '尚未填写 API Key' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const headers: Record<string, string> = {};
      if (cfg.apiKey.trim()) {
        headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
      }
      const res = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        redirect: 'error',
        headers,
        signal: controller.signal,
      });
      if (res.ok) {
        // A non-JSON 200 can still be a reachable minimal proxy.
        const parsed = await responseJson(res) as { error?: unknown; data?: Array<{ id?: unknown }> } | null;
        if (parsed?.error) {
          return {
            ok: false,
            detail: '接口返回异常，请检查服务地址（末尾通常需含 /v1）与服务状态',
          };
        }
        if (parsed && Array.isArray(parsed.data)) {
          const ids = parsed.data
            .map((row) => (typeof row?.id === 'string' ? row.id.trim() : ''))
            .filter(id => id && id.length <= 256 && !/[\p{Cc}\p{Cf}]/u.test(id) &&
              (!cfg.apiKey.trim() || !id.includes(cfg.apiKey.trim())));
          if (isLocal && ids.length === 0) {
            return {
              ok: false,
              detail: '已连通本地服务，但尚未加载任何模型，请先在服务中加载模型',
            };
          }
          const wanted = cfg.model.trim();
          if (isLocal && (!wanted || !ids.includes(wanted))) {
            const sample =
              ids.find((id) => !/(?:^|[-/_])embed(?:ding)?(?:[-._/]|$)/i.test(id)) ?? ids[0];
            return {
              ok: false,
              detail: wanted
                ? `已连通本地服务，但未找到模型「${wanted}」。请点上方「获取模型」选择（如 ${sample}）`
                : `已连通本地服务，请点上方「获取模型」选择已加载模型（如 ${sample}）`,
            };
          }
        }
        return { ok: true, detail: `连接正常（模型：${cfg.model || '未指定'}）` };
      }
      void res.body?.cancel().catch(() => {});
      return { ok: false, detail: `连接失败（状态码 ${res.status}），请检查地址与密钥` };
    } catch {
      return {
        ok: false,
        detail: isLocal
          ? '未检测到本地服务运行，请先启动 Ollama 或 LM Studio'
          : '网络请求失败，请检查服务地址与连接。',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
