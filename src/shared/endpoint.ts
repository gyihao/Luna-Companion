// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, OpenAIPresetId } from './types';

// One parser for discovery, testing, chat and backup routing. HTTP is only
// for a model running on this computer. Never put a key in a visible URL.
export function compatibleEndpoint(raw: string, preset?: OpenAIPresetId) {
  const base = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https?:\/\/[^/]/i.test(base) || /[?#\\\s\p{Cc}]|^https?:\/\/[^/]*@/iu.test(base))
    throw new Error('接口地址请勿包含账号、密钥或查询参数。请将密钥填入 API Key。');
  let url: URL;
  try { url = new URL(base); } catch { throw new Error('请填写完整的接口地址。'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!local && url.protocol !== 'https:') throw new Error('远程接口请使用 HTTPS，仅本机模型可以使用 HTTP。');
  if (local && url.pathname === '/' &&
      (preset === 'lmstudio' || preset === 'ollama' || url.port === '1234' || url.port === '11434')) {
    url.pathname = '/v1';
  }
  return { baseUrl: url.href.replace(/\/+$/, ''), local };
}

function changedKey(a: LunaSettings['gemini'] | LunaSettings['openaiCompat'],
                    b: LunaSettings['gemini'] | LunaSettings['openaiCompat']) {
  return a.apiKey !== b.apiKey || !!a.hasApiKey !== !!b.hasApiKey;
}

export function destinationChanged(before: LunaSettings, after: LunaSettings) {
  if (before.activeProvider !== after.activeProvider) return true;
  switch (after.activeProvider) {
    case 'openai-compat':
      return before.engines?.currentId !== after.engines?.currentId ||
        before.openaiCompat.baseUrl !== after.openaiCompat.baseUrl ||
        changedKey(before.openaiCompat, after.openaiCompat);
    case 'gemini-api': return changedKey(before.gemini, after.gemini);
    case 'agy-cli': return before.agyCli.binaryPath !== after.agyCli.binaryPath;
    default: return false;
  }
}

// Keep the local choices. Inherited permissions stay on hold until the user
// has reviewed the new primary and released the existing privacy switch.
export function shouldPauseSharing(before: LunaSettings, after: LunaSettings) {
  if (!destinationChanged(before, after)) return false;
  const { remarks: r, autonomy: a, journal: j } = before;
  return r.online || r.shareMedia || r.shareGame || r.shareWork || r.shareCodexSteps || r.shareCodexContext ||
    a.think || a.interact || a.routine || j.diary || j.essay || Object.values(before.chatContext).some(Boolean) ||
    Object.values(before.memoryPolicy ?? {}).some(policy => policy.share.length > 0);
}
