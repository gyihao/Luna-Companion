// SPDX-License-Identifier: MPL-2.0
import { backgroundPaused, sharingPaused } from '../../shared/pauses';
import type { MemoryCompanion } from '../memory/companion';
import { Dispatch } from './dispatch';
import type { ChoicePurpose } from '../../shared/life-cue';
import { GenerationQueue } from '../generation';
import { sameGenerationPolicy } from '../generation-policy';
import { routeRemarks } from '../../shared/remark-routing';
import type { RemarkJob } from '../remarks';
import { ApiMeter, BudgetStop } from '../api-meter';
import { buildLunaSystemPrompt } from '../../shared/persona';
import type {
  AgyUsageSummary,
  ChatMessage,
  ChatProvider,
  ChatRequest,
  ChatSendPayload,
  ChatStreamEvent,
  LunaSettings,
  ModelCatalog,
} from '../../shared/types';
import type { LunaStore } from '../store';
import { AgyCliProvider } from './agyCli';
import { listApiModels } from './apiModels';
import { GeminiApiProvider } from './gemini';
import { OfflineLunaProvider } from './offline';
import { OpenAICompatProvider } from './openaiCompat';

// Only complete, same-service turns can leave the local transcript. Never copy
// an older attachment into a new request, even if it is still visible locally.
function buildMessages(history: ChatMessage[], current: ChatMessage): ChatRequest['messages'] {
  const context: ChatRequest['messages'] = [];
  for (let i = 0; i + 1 < history.length; i += 2) {
    const user = history[i];
    const reply = history[i + 1];
    if (user.role !== 'user' || reply.role !== 'assistant' ||
        user.provider !== current.provider || reply.provider !== current.provider ||
        user.localOnly || user.temporary || user.error || reply.error || reply.fallbackUsed || !user.text.trim()) continue;
    context.push({ role: 'user', text: user.text }, { role: 'assistant', text: reply.text });
  }
  // Leave space for this message under the original 16-message cap.
  return [...context.slice(-14), {
    role: 'user',
    text: current.text,
    ...(current.imageDataUrl ? { imageDataUrl: current.imageDataUrl } : {}),
  }];
}

type Emit = (event: ChatStreamEvent) => void;

export class ProviderManager {
  private active?: { requestId: string; controller: AbortController; emit: Emit };

  private readonly queue = new GenerationQueue();
  private readonly dispatch: Dispatch;
  readonly meter: ApiMeter;
  constructor(private readonly store: LunaStore, private readonly portableAgy?: string,
              private readonly currentContext?: (settings: LunaSettings, question: string) => string,
              private readonly companion?: MemoryCompanion) {
    this.meter = new ApiMeter(store);
    this.dispatch = new Dispatch(this.meter, s => this.provider(s));
  }

  // Each request sees a fixed snapshot, including a connection test made
  // against an unsaved draft. A test must never switch the live destination.
  private provider(settings: LunaSettings, kind = settings.activeProvider): ChatProvider {
    const read = () => settings;
    switch (kind) {
      case 'gemini-api': return new GeminiApiProvider(read);
      case 'agy-cli': return new AgyCliProvider(read, () => this.store.getSandboxDir(), this.portableAgy);
      case 'openai-compat': return new OpenAICompatProvider(read);
      case 'offline': return new OfflineLunaProvider(read);
      default: throw new Error('请选择对话引擎。');
    }
  }

  checkHealth(draft: LunaSettings): Promise<{ ok: boolean; detail: string }> {
    return this.provider(draft).checkHealth();
  }

  async chooseActivity(settings: LunaSettings, purpose: ChoicePurpose, request: ChatRequest,
                       backup: ChatRequest, signal: AbortSignal, eligible: () => boolean, reserve: () => boolean) {
    const version = this.store.generationVersion;
    if (settings.activeProvider !== 'openai-compat' && settings.activeProvider !== 'gemini-api') return;
    if (backgroundPaused(settings) || !settings.autonomy?.[purpose] || settings.autonomy.mode === 'classic' ||
        !sameGenerationPolicy(settings, this.store.getSettings())) return;
    const valid = () => !this.active && version === this.store.generationVersion && eligible();
    const answer = await this.queue.submit({
      kind: purpose === 'interact' ? 'companion' : 'idle', key: 'autonomy', signal, valid,
      expires: Date.now() + 18_000,
    }, async (signal, current) => {
      if (!current()) return;
      if (!reserve()) return null;
      return this.dispatch.send({ settings: routeRemarks(settings, 'companion'), purpose: 'remarks', category: 'autonomy',
        request, backup, signal, current, reserveBackup: reserve });
    });
    if (answer !== undefined && !signal.aborted && valid()) return answer?.result.fullText.trim() ?? '';
  }

  async writeJournal(settings: LunaSettings, request: ChatRequest, backup: ChatRequest,
                     manual: boolean, signal: AbortSignal, eligible: () => boolean) {
    const version = this.store.generationVersion;
    if (settings.activeProvider !== 'openai-compat' && settings.activeProvider !== 'gemini-api') return;
    if (backgroundPaused(settings) || !sameGenerationPolicy(settings, this.store.getSettings())) return;
    const valid = () => !this.active && version === this.store.generationVersion && eligible();
    const answer = await this.queue.submit({
      kind: manual ? 'manual' : 'diary', key: 'journal', signal, valid, expires: Date.now() + 120_000,
    }, (signal, current) => this.dispatch.send({
      settings, request, backup, purpose: 'diary', signal, current,
      reserveBackup: () => manual || (this.meter.snapshot().diary ?? 0) < 4,
    }));
    if (answer && !signal.aborted && valid()) return { text: answer.result.fullText, backup: answer.fallback };
  }

  // A backup only sees the explicit generic prompt prepared by OnlineRemarks.
  async sendRemark(settings: LunaSettings, request: ChatRequest, signal: AbortSignal, job?: RemarkJob) {
    if (backgroundPaused(settings) || this.active || !settings.remarks.online || settings.activeProvider === 'offline') return '';
    const version = this.store.generationVersion;
    const live = this.store.getSettings();
    const channel = settings.apiBudget?.channel;
    const scene = job?.scene ?? (channel === 'work' ? 'work' : channel === 'media' ? 'music' : 'idle');
    if (!sameGenerationPolicy(settings, job || channel ? routeRemarks(live, scene) : live)) return '';
    const valid = () => !this.active && version === this.store.generationVersion && (job?.valid() ?? true);
    const value = await this.queue.submit({
      kind: job?.kind ?? 'companion', key: job?.key ?? 'remark', valid, signal,
      expires: Date.now() + 20_000,
    }, (signal, current) => this.dispatch.send({
      settings, purpose: 'remarks', scene, request: { systemPrompt: request.systemPrompt, messages: request.messages },
      backup: job?.backup, reserveBackup: job?.reserveBackup, signal, current,
    }));
    if (!value || signal.aborted || !valid()) return '';
    if (value.fallback) job?.onBackup();
    return value.result.fullText;
  }

  invalidate() {
    this.abort();
    this.queue.cancelAll();
  }

  close() {
    this.abort();
    this.queue.close();
  }

  async listModels(draft: LunaSettings): Promise<ModelCatalog> {
    // Explicit discovery reads only the draft, never the active chat or its history.
    try {
      switch (draft.activeProvider) {
        case 'agy-cli':
          return await new AgyCliProvider(() => draft, () => this.store.getSandboxDir(), this.portableAgy)
            .listModels();
        case 'gemini-api':
        case 'openai-compat': return await listApiModels(draft);
        default: return { models: [], detail: '离线陪伴无需选择模型' };
      }
    } catch {
      return { models: [], detail: '未能获取模型列表，可手动输入模型 ID' };
    }
  }

  getAgyUsage(): Promise<AgyUsageSummary> {
    return new AgyCliProvider(
      () => this.store.getSettings(), () => this.store.getSandboxDir(), this.portableAgy,
    ).getUsageSummary();
  }

  abort(requestId?: string): void {
    const active = this.active;
    if (!active || (requestId !== undefined && active.requestId !== requestId)) return;
    this.active = undefined;
    active.controller.abort();
    active.emit({ requestId: active.requestId, type: 'error', cancelled: true, error: '已停止回复。' });
  }

  async streamReply(payload: ChatSendPayload, emit: Emit): Promise<void> {
    const { requestId, threadId, imageDataUrl } = payload;
    const text = payload.text.trim();
    const temporary = payload.temporary === true;
    if (temporary) {
      const send = emit;
      emit = event => send({ ...event, temporary: true });
      if (this.store.getSettings().activeProvider === 'agy-cli') {
        emit({ requestId, type: 'error', error: '临时谈话仅支持离线和 API 模型。' });
        return;
      }
    }
    if (this.active?.requestId === requestId) return;
    if (this.active || !threadId || threadId !== this.store.threadId) {
      emit({ requestId, type: 'error', error: '当前对话已变更或仍在回复，请重新确认后发送。' });
      return;
    }
    if ((!text && !imageDataUrl) || (imageDataUrl && !/^data:image\/(png|jpe?g|webp);base64,[\w+/=]+$/i.test(imageDataUrl))) {
      emit({ requestId, type: 'error', error: '请输入文字，或附上 PNG、JPEG 或 WebP 图片。' });
      return;
    }

    const controller = new AbortController();
    this.active = { requestId, controller, emit };
    const settings = this.store.getSettings();
    const version = this.store.generationVersion;
    if ((settings.guide?.temporary && !temporary) || (settings.guide?.pauseAI && settings.activeProvider !== 'offline')) {
      this.active = undefined;
      emit({ requestId, type:'error', error: settings.guide?.pauseAI ? '在线 AI 已暂停，请在资料权限恢复。' : '请使用临时聊天。' });
      return;
    }
    let memory: ReturnType<MemoryCompanion['prepare']> | undefined;
    const current = () => (memory?.valid() ?? true) && !controller.signal.aborted && this.store.threadId === threadId &&
      version === this.store.generationVersion;
    const kind = settings.activeProvider;
    const user: ChatMessage = {
      id: 'user-' + requestId, role: 'user', text, imageDataUrl, provider: kind, createdAt: Date.now(),
    };

    try {
      const history = temporary ? [] : this.store.getHistory('model').messages;
      const previous = history.at(-2);
      memory = this.companion?.prepare(settings, payload,
        previous?.role === 'user' && previous.localOnly ? previous.id : undefined);
      if (memory?.localOnly || payload.noMemory) user.localOnly = true;
      const previousId = kind === 'agy-cli' ? this.store.takeAgySessionId() : undefined;
      // These facts are only for this explicitly submitted turn. Do not
      // resume a CLI conversation containing a previous transient snapshot.
      const context = temporary || sharingPaused(settings) || kind === 'offline' ? '' : this.currentContext?.(settings, text) ?? '';
      const request: ChatRequest = {
        systemPrompt: buildLunaSystemPrompt(settings.persona) + context +
          (sharingPaused(settings) || payload.noMemory ? '' : memory?.context ?? ''),
        messages: buildMessages(history, user),
        // Attachment turns always start fresh and never become resumable.
        sessionId: imageDataUrl || context || user.localOnly ? undefined : previousId,
      };

      const answer = await this.queue.submit({
        kind: 'chat', key: requestId, expires: Date.now() + 180_000, valid: current, signal: controller.signal,
      }, (signal, valid) => this.dispatch.send({
        settings: temporary ? { ...settings, fallbackToOffline: false } : settings,
        purpose: 'chat', request, signal, current: valid,
        backup: temporary || imageDataUrl ? undefined : {
          systemPrompt: buildLunaSystemPrompt({ userTitle: '你', tone: 'balanced-warm', customPrompt: '' }),
          messages: [{ role: 'user', text }],
        },
        fallback: provider => emit({ requestId, type: 'fallback', provider }),
        delta: (delta, provider) => emit({ requestId, type: 'delta', delta, provider }),
        mood: (mood, provider) => emit({ requestId, type: 'mood', mood, provider }),
      }));
      if (!answer || !current()) {
        if (this.active?.controller === controller) this.abort(requestId);
        return;
      }
      const { result, provider, fallback: fallbackUsed } = answer;
      const { fullText, mood } = result;
      if (!temporary) this.store.appendTurn(threadId, user, {
        id: 'luna-' + requestId, role: 'assistant', text: fullText, mood, provider, fallbackUsed,
        createdAt: Date.now(),
      }, provider === 'agy-cli' && !imageDataUrl && !context && !user.localOnly ? result.sessionId : undefined);
      if (!temporary) memory?.complete();
      // The choice belongs to this live reply only. Never persist it or
      // forward it to another model in a later turn.
      emit({ requestId, type: 'done', fullText, mood, provider, fallbackUsed,
        ...(provider !== 'offline' && result.reaction ? { reaction: result.reaction } : {}),
      });
    } catch (error) {
      if (!current() && this.active?.controller === controller) this.abort(requestId);
      else if (current()) {
        // SDK errors may contain raw diagnostics and credential fragments.
        const detail = kind === 'gemini-api' && !(error instanceof BudgetStop)
          ? 'Gemini 请求未完成，请检查网络、密钥、模型和额度。'
          : error instanceof Error ? error.message : '本次对话未能完成。';
        emit({ requestId, type: 'error', provider: kind, error: detail });
      }
    } finally {
      if (this.active?.controller === controller) this.active = undefined;
    }
  }
}
