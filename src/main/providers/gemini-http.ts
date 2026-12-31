// SPDX-License-Identifier: MPL-2.0
import type { HttpOptions } from '@google/genai';

// Override SDK environment defaults: a Gemini key is never a grant to use
// an unrelated host, including for model discovery or the connection test.
const gemini = new URL('https://generativelanguage.googleapis.com/');

export function geminiHttp(timeout?: number, signal?: AbortSignal): HttpOptions {
  return {
    baseUrl: gemini.href, retryOptions: { attempts: 1 }, timeout,
    fetch: async (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.origin !== gemini.origin || url.username || url.password)
        throw new Error('Gemini 服务地址不匹配。');
      return fetch(input, { ...init, redirect: 'error', ...(signal ? { signal } : {}) });
    },
  };
}
