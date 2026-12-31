// SPDX-License-Identifier: MPL-2.0
export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

// Direct Gemini Interactions API only. CLI models already include their effort in the slug.
export function geminiThinkingLevels(model: string): GeminiThinkingLevel[] {
  switch (model.trim()) {
    case 'gemini-helium': return ['minimal', 'low', 'medium', 'high', 'xhigh'];
    case 'gemini-4-hydrogen':
    case 'gemini-4-neon': return ['low', 'medium', 'high', 'xhigh'];
    case 'gemini-4-carbon': return ['low', 'medium', 'high'];
    default: return [];
  }
}
