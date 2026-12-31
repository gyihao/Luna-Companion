// SPDX-License-Identifier: MPL-2.0
// The compatibility endpoint can stream indefinitely or omit Content-Length.
// Count the decoded response bytes before parsing JSON or retaining SSE lines.
const jsonLimit = 4 * 1024 * 1024;
export const streamLimit = 16 * 1024 * 1024;
export const lineLimit = 1024 * 1024;
const oversized = () => new Error('接口返回的内容过长，已停止读取。');

async function* chunks(response: Response, limit: number) {
  if (!response.body) return;
  const reader = response.body.getReader();
  let total = 0;
  let ended = false;
  try {
    if (Number(response.headers.get('content-length')) > limit) throw oversized();
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        throw new Error('接口连接中断，未收到完整回复。');
      });
      if (done) { ended = true; return; }
      total += value.byteLength;
      if (total > limit) throw oversized();
      if (value.byteLength) yield value;
    }
  } finally {
    if (!ended) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function responseJson(response: Response): Promise<unknown> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of chunks(response, jsonLimit)) text += decoder.decode(chunk, { stream: true });
  text += decoder.decode();
  try { return JSON.parse(text); } catch { return null; }
}

export async function* responseLines(response: Response) {
  const decoder = new TextDecoder();
  let pending = '';
  let size = 0;
  for await (const chunk of chunks(response, streamLimit)) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? chunk.length : newline;
      size += end - start;
      if (size > lineLimit) throw oversized();
      pending += decoder.decode(chunk.subarray(start, end), { stream: newline < 0 });
      if (newline < 0) break;
      yield pending;
      pending = '';
      size = 0;
      start = newline + 1;
    }
  }
  pending += decoder.decode();
  if (pending) yield pending;
}
