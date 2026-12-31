// SPDX-License-Identifier: MPL-2.0
import { GoogleGenAI, type Interactions } from '@google/genai';
import { geminiHttp } from './gemini-http';
import { geminiRequest } from './request-config';
import { MoodStreamParser } from '../../shared/mood';
import { geminiThinkingLevels } from '../../shared/types';
import type {
  ChatProvider,
  ChatProviderResult,
  ChatRequest,
  LunaSettings,
  MoodId,
} from '../../shared/types';

function parseImageDataUrl(
  dataUrl: string,
): { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase().replace('image/jpg', 'image/jpeg') as 'image/png' | 'image/jpeg' | 'image/webp';
  return { mimeType, base64: match[2] };
}

export class GeminiApiProvider implements ChatProvider {
  readonly kind = 'gemini-api' as const;

  constructor(private readonly getSettings: () => LunaSettings) {}

  async sendStream(
    req: ChatRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
    onMood?: (mood: MoodId) => void,
  ): Promise<ChatProviderResult> {
    const cfg = this.getSettings().gemini;
    const { apiKey, model } = geminiRequest(cfg, req);
    const ai = new GoogleGenAI({
      apiKey, enterprise: false,
      httpOptions: geminiHttp(),
    });

    const steps: Interactions.Step[] = req.messages.map((m) => {
      if (m.role === 'user') {
        const content: Interactions.Content[] = [];
        const text = m.text.trim();
        if (text) {
          content.push({ type: 'text', text });
        } else if (m.imageDataUrl) {
          content.push({ type: 'text', text: '请帮我看看这张图片。' });
        }
        if (m === req.messages.at(-1) && m.imageDataUrl) {
          const img = parseImageDataUrl(m.imageDataUrl);
          if (img) {
            content.push({
              type: 'image',
              data: img.base64,
              mime_type: img.mimeType,
            });
          }
        }
        return {
          type: 'user_input',
          content,
        };
      }

      return {
        type: 'model_output',
        content: [{ type: 'text', text: m.text }],
      };
    });

    const stream = await ai.interactions.create({
      model,
      ...(cfg.thinkingLevel && geminiThinkingLevels(model).includes(cfg.thinkingLevel)
        ? { generation_config: { thinking_level: cfg.thinkingLevel } } : {}),
      input: steps,
      system_instruction: req.systemPrompt,
      store: false,
      stream: true,
      automatic_continuation: false,
    }, { signal, retries: { strategy: 'none' }, maxRetries: 0 });

    const parser = new MoodStreamParser();
    let completed = false;
    let usage: ChatProviderResult['usage'];

    for await (const event of stream) {
      if (signal?.aborted) {
        throw new Error('已取消回复');
      }
      if (event.event_type === 'error') throw new Error('服务中途停止了回复。');
      if (event.event_type === 'interaction.completed') {
        completed = event.interaction.status === 'completed';
        const stats = event.interaction.usage;
        if (stats?.total_input_tokens != null && stats.total_output_tokens != null) {
          usage = { input: stats.total_input_tokens, output: stats.total_output_tokens + (stats.total_thought_tokens ?? 0) };
        }
      }
      if (event.event_type === 'step.delta' && event.delta?.type === 'text') {
        const chunk = event.delta.text ?? '';
        if (!chunk) continue;
        const parsed = parser.push(chunk);
        if (parsed.mood) onMood?.(parsed.mood);
        if (parsed.delta) onDelta(parsed.delta);
      }
    }

    if (!completed) throw new Error('没有收到完整回复。');
    const final = parser.flush();
    if (final.delta) onDelta(final.delta);

    return {
      usage,
      fullText: final.fullText,
      mood: final.mood,
      reaction: final.reaction,
    };
  }

  async checkHealth(): Promise<{ ok: boolean; detail: string }> {
    const cfg = this.getSettings().gemini;
    const apiKey = cfg.apiKey.trim();
    if (!apiKey) {
      return { ok: false, detail: '尚未填写 Gemini API Key' };
    }

    const model = cfg.model?.trim();
    if (!model) return { ok: false, detail: '请先在设置里填写 Gemini 模型名称。' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const ai = new GoogleGenAI({
        apiKey, enterprise: false,
        httpOptions: geminiHttp(8000, controller.signal),
      });
      await ai.models.get({ model });
      return { ok: true, detail: `Gemini 连接正常（当前模型：${model}）` };
    } catch {
      return { ok: false, detail: 'Gemini 连接检查未通过，请确认密钥、模型 ID 与访问权限。' };
    } finally {
      clearTimeout(timer);
    }
  }
}
