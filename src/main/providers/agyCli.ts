// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { MoodStreamParser } from '../../shared/mood';
import { lineLimit, streamLimit } from './response';
import type {
  AgyUsageSummary,
  ChatProvider,
  ChatProviderResult,
  ChatRequest,
  LunaSettings,
  ModelCatalog,
  MoodId,
} from '../../shared/types';

const execFileAsync = promisify(execFile);
const queryTimeoutMs = { version: 15_000, usage: 45_000, models: 45_000 };
const modelId = /^[a-z0-9][a-z0-9._-]{0,126}$/i;
const conversationId = /^[a-z0-9][a-z0-9._-]{0,255}$/i;

class AgyPathError extends Error {}

// Only inspect the exact selection and, for a folder, its direct agy.exe.
// The program path may be pasted from Explorer with delimiters or spaces.
function windowsSelection(input: string): string {
  if (!/^[a-z]:[\\/]/i.test(input)) throw new AgyPathError('请选择本机的 agy.exe 或它所在的文件夹');
  const target = path.win32.normalize(input).replace(/(agy\.exe)\\+$/i, '$1');
  if (path.win32.basename(target).toLowerCase() === 'antigravity.exe')
    throw new AgyPathError('选到的是桌面客户端，请指定 agy.exe 或它所在的文件夹');
  try {
    const selected = fs.statSync(target, { throwIfNoEntry: false });
    if (selected?.isFile()) {
      if (path.win32.basename(target).toLowerCase() !== 'agy.exe') throw new AgyPathError('请选择 agy.exe 或它所在的文件夹');
      return target;
    }
    if (selected?.isDirectory()) {
      const exe = path.win32.join(target, 'agy.exe');
      if (fs.statSync(exe, { throwIfNoEntry: false })?.isFile()) return exe;
      throw new AgyPathError('此文件夹内没有 agy.exe，请检查是否还需进入 bin 文件夹');
    }
    throw new AgyPathError('指定的 agy 路径不存在，请检查盘符和文件名');
  } catch (error) {
    if (error instanceof AgyPathError) throw error;
    throw new AgyPathError('无法访问指定的 agy 路径，请检查磁盘和读取权限');
  }
}

function resolveAgyBinary(customPath: string, portable?: string): string {
  // Windows "Copy as path" includes quotes. execFile takes a filename
  // directly, so passing the quotes through makes even an installed CLI fail.
  const trimmed = customPath.trim().replace(/^(["'])(.+)\1$/, '$2').trim();
  if (process.platform === 'win32' && trimmed) {
    if (/^agy(?:\.exe)?$/i.test(trimmed)) return 'agy.exe';
    return windowsSelection(trimmed);
  }
  if (trimmed) return trimmed;

  // Do not depend on the process cwd or change Windows PATH. A user-selected
  // binary always wins, even if unavailable. Never retry a command elsewhere.
  if (portable && fs.existsSync(portable)) return portable;

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const defaultExe = path.join(localAppData, 'agy', 'bin', 'agy.exe');
    if (fs.existsSync(defaultExe)) {
      return defaultExe;
    }
  }
  return process.platform === 'win32' ? 'agy.exe' : 'agy';
}

// Diagnostic output can include paths, account identifiers or a sign-in URL.
// Only return fixed errors, validated model choices and quota fields to the UI.
type Query = 'version' | 'usage' | 'models';
function cliFailure(error: unknown, action: Query, fallback?: string): string {
  if (error instanceof AgyPathError) return error.message;
  const e = error as { code?: string | number; killed?: boolean; signal?: string;
    stderr?: string; stdout?: string; message?: string } | undefined;
  if (e?.code === 'ENOENT') return '找不到 agy。请在「智能引擎」检查程序路径';
  if (e?.code === 'EACCES' || e?.code === 'EPERM') return '没有权限运行 agy，请检查程序权限';
  if (e?.code === 'EINVAL' || e?.code === 'ENOEXEC') return '无法启动 agy，请指定有效的程序文件';
  if (e?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'agy 返回的内容过长，无法读取';
  if (e?.killed || e?.code === 'ETIMEDOUT' || e?.signal === 'SIGTERM' || e?.signal === 'SIGKILL') {
    const name = { version: 'agy 版本检测', models: '模型列表查询', usage: '额度查询' }[action];
    return name + '超时（' + queryTimeoutMs[action] / 1000 + ' 秒），请稍后再试';
  }
  const diagnostic = [e?.stderr, e?.stdout, e?.message]
    .map(value => typeof value === 'string' ? value.slice(0, 2048) : '').join('\n');
  if (action === 'usage' && /not available with a Gemini API key/i.test(diagnostic))
    return 'Gemini API Key 登录不支持此额度查询';
  if (action === 'usage' && /no quota summary is available/i.test(diagnostic))
    return '当前账号未提供额度摘要';
  if (action !== 'version' &&
      /(?:unknown|unrecognized|unsupported|invalid|unexpected|no such|not a valid) (?:command|subcommand|flag|option|argument)|flag provided but not defined|未知(?:命令|选项)|不支持.{0,8}(?:命令|选项)/i.test(diagnostic))
    return action === 'models' ? '当前 agy 不支持列出模型，请手填模型 ID' : '当前 agy 不支持此额度命令';
  if (/not (?:logged|signed) in|unauthenticated|authentication required|please (?:log ?in|sign in)|(?:login|auth|token) (?:required|expired)|未登录|请先登录|登录已过期/i.test(diagnostic))
    return 'agy 提示需要登录，请检查 CLI 登录状态';
  if (/ETIMEDOUT|timed? ?out|deadline[_ ]?exceeded|超时/i.test(diagnostic))
    return 'agy 报告请求超时，请检查网络或代理';
  if (/ECONN(?:REFUSED|RESET)|ENOTFOUND|network (?:error|unreachable)|failed to fetch|网络异常/i.test(diagnostic))
    return 'agy 连接失败，请检查网络';
  const code = typeof e?.code === 'number' ? '（退出码 ' + e.code + '）' : '';
  return fallback ?? ({version: 'agy 版本检测失败', models: 'agy 模型查询失败', usage: 'agy 额度查询失败'}[action] + code);
}

function fields(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function modelResult(stdout: string): ModelCatalog {
  const raw = stdout.replace(/\x1b\[[0-9;]*m/g, '').trim();
  const items = new Map<string, string>();
  const add = (id: unknown, label?: unknown) => {
    if (typeof id !== 'string' || !modelId.test(id) || items.has(id)) return;
    const display = typeof label === 'string' && /^[\p{L}\d .+_&()/-]{1,120}$/u.test(label) ? label.trim() : '';
    items.set(id, display || id);
  };
  // The regular CLI output is a two-column table. Some versions wrap it in JSON.
  let table = raw;
  if (raw.startsWith('{') || raw.startsWith('[')) {
    table = '';
    try {
      const json: unknown = JSON.parse(raw);
      const envelope = fields(json);
      const command = fields(envelope?.command);
      if (envelope?.error || envelope?.success === false || envelope?.ok === false ||
          (envelope?.status && envelope.status !== 'SUCCESS') || (command && command.name !== 'models'))
        return { models: [], detail: cliFailure({ stdout: raw }, 'models') };
      const rows = Array.isArray(json) ? json : fields(command?.data)?.models ?? envelope?.models;
      if (Array.isArray(rows)) for (const row of rows) {
        const entry = fields(row);
        if (entry) add(entry.id ?? entry.slug, entry.label ?? entry.displayName);
        else add(row);
      }
      if (!items.size && typeof envelope?.response === 'string') table = envelope.response;
    } catch { /* Unrecognized output stays private. */ }
  }
  for (const line of table.split(/\r?\n/)) {
    const match = line.trim().match(/^(\S+)(?:\s+(.+))?$/);
    if (match && /[._-]|\d/.test(match[1])) add(match[1], match[2]);
  }
  const models = Array.from(items, ([id, label]) => ({ id, label })).slice(0, 500);
  const detail = models.length ? '已读取 ' + models.length + ' 个模型' :
    cliFailure({ stdout: raw }, 'models', '未读到可选模型，可保留默认或手填 ID');
  return { models, detail };
}

function quotaLabel(value: unknown): string {
  return typeof value === 'string' && /^[\p{L}\d .+_&()/-]{1,64}$/u.test(value) ? value.trim() : '';
}

// A group may expose a short window and a weekly one. Keep each reading
// separate, even when the percentages match. Never print the CLI transcript.
function quotaLimits(groups: unknown): NonNullable<AgyUsageSummary['limits']> {
  const limits: NonNullable<AgyUsageSummary['limits']> = [];
  if (!Array.isArray(groups)) return limits;
  for (const item of groups) {
    const group = fields(item);
    if (!Array.isArray(group?.buckets)) continue;
    for (const row of group.buckets) {
      const bucket = fields(row);
      if (!bucket || bucket.disabled) continue;
      const amount = bucket.remaining_amount;
      const total = bucket.total_amount;
      const fraction = bucket.remaining_fraction ?? (
        typeof total === 'number' && Number.isSafeInteger(total) && total > 0 &&
        typeof amount === 'number' && Number.isSafeInteger(amount) ? amount / total : undefined);
      let remaining: string;
      if (typeof fraction === 'number' && fraction >= 0 && fraction <= 1) {
        const pct = Math.round(fraction * 1000) / 10;
        remaining = pct === 0 && fraction > 0 ? '<0.1%' :
          pct === 100 && fraction < 1 ? '>99.9%' : pct + '%';
      } else if (typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0) {
        remaining = String(amount);
      } else continue;
      const name = quotaLabel(bucket.name);
      const family = quotaLabel(group.name) || name || '模型组';
      const key = quotaLabel(bucket.window) || quotaLabel(bucket.id).split('-').at(-1) || '';
      const window = /^(weekly|week|7d|7 days?)$/i.test(key) ? '每周'
        : /^5\s*(h|hr|hours?)$/i.test(key) ? '5 小时'
        : quotaLabel(bucket.window) || (name !== family ? name : '');
      const time = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
      const resetAt = Number.isFinite(time) && time > 0 ? time : undefined;
      const remainingFraction = typeof fraction === 'number' && fraction >= 0 && fraction <= 1 ? fraction : undefined;
      limits.push({ group: family, window, remaining, resetAt, remainingFraction });
    }
  }
  return limits;
}

function usageResult(stdout: string): Omit<AgyUsageSummary, 'updatedAt'> {
  const fail = (summaryText: string) => ({ available: false, summaryText });
  const raw = stdout.trim();
  if (!raw) return fail('agy 未返回额度信息');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch {
    return fail(cliFailure({ stdout: raw }, 'usage', '无法识别 agy 的额度格式'));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return fail('无法识别 agy 的额度格式');
  const data = parsed as Record<string, unknown>;
  if (data.error || data.success === false || data.ok === false || data.status === 'ERROR')
    return fail(cliFailure({ stdout: raw }, 'usage'));
  const command = fields(data.command);
  if (command?.name === 'usage') {
    const limits = quotaLimits(fields(command.data)?.groups);
    if (limits.length) return { available: true, limits, summaryText: '已获取 ' + limits.length + ' 项额度' };
  }
  const plan = typeof data.plan === 'string' ? data.plan : data.tier;
  const label = quotaLabel(plan);
  const value = data.remaining_percent;
  const percent = typeof value === 'number' ? value :
    typeof value === 'string' && /^\d{1,3}(?:\.\d+)?%?$/.test(value.trim()) ? parseFloat(value) : NaN;
  const summary = typeof data.summary === 'string' ? data.summary.trim() : '';
  const remaining = percent >= 0 && percent <= 100 ? '剩余 ' + percent + '%'
    : /^(?:剩余|可用|已用|remaining|used)\s*[:：]?\s*\d+(?:\.\d+)?(?:%|\s*\/\s*\d+|\s*(?:credits|tokens|次|点))$/i.test(summary)
      ? summary : '';
  if (!remaining) return fail('agy 未提供可识别的剩余额度');
  const explicit = remaining.match(/^(?:剩余|可用|remaining)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(%|\/\s*\d+)$/i);
  const numerator = Number(explicit?.[1]);
  const denominator = explicit?.[2] === '%' ? 100 : Number(explicit?.[2].slice(1));
  const remainingFraction = denominator > 0 && numerator <= denominator ? numerator / denominator : undefined;
  return { available: true, summaryText: [label, remaining].filter(Boolean).join(' · '), remainingFraction };
}

function extractDeltaFromJson(obj: Record<string, unknown>): {
  text?: string;
  sessionId?: string;
} {
  const sessionId =
    (typeof obj.conversation_id === 'string' && obj.conversation_id) ||
    (typeof obj.conversationId === 'string' && obj.conversationId) ||
    (typeof obj.session_id === 'string' && obj.session_id) ||
    undefined;

  const stepUpdate = obj.step_update as Record<string, unknown> | undefined;
  if (stepUpdate && typeof stepUpdate.text_delta === 'string') {
    return { text: stepUpdate.text_delta, sessionId };
  }

  const delta = obj.delta as Record<string, unknown> | undefined;
  if (delta && typeof delta.text === 'string') {
    return { text: delta.text, sessionId };
  }

  if (typeof obj.text_delta === 'string') {
    return { text: obj.text_delta, sessionId };
  }

  if (typeof obj.text === 'string' && obj.event !== 'user_message') {
    return { text: obj.text, sessionId };
  }

  const result = obj.result as Record<string, unknown> | undefined;
  if (result && typeof result.text === 'string') {
    return { text: result.text, sessionId };
  }

  return { sessionId };
}

function writeTempImage(sandboxDir: string, dataUrl: string): string | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) return null;
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const target = path.join(sandboxDir, `luna-input-${globalThis.crypto.randomUUID()}.${ext}`);
  try {
    fs.writeFileSync(target, Buffer.from(match[2], 'base64'), { flag: 'wx' });
  } catch {
    throw new Error('未能准备临时图片，请检查存储空间和写入权限。');
  }
  return target;
}

export class AgyCliProvider implements ChatProvider {
  readonly kind = 'agy-cli' as const;

  constructor(
    private readonly getSettings: () => LunaSettings,
    private readonly getSandboxDir: () => string,
    private readonly portableAgy?: string,
  ) {}

  async sendStream(
    req: ChatRequest,
    onDelta: (chunk: string) => void,
    signal?: AbortSignal,
    onMood?: (mood: MoodId) => void,
  ): Promise<ChatProviderResult> {
    const cfg = this.getSettings().agyCli;
    const model = (req.model || cfg.model || '').trim();
    if (model && !modelId.test(model)) throw new Error('请检查 Antigravity 模型 ID。');
    if (req.sessionId !== undefined && (typeof req.sessionId !== 'string' || !conversationId.test(req.sessionId)))
      throw new Error('无法继续该对话，请重新发送。');
    if (signal?.aborted) throw new Error('已取消回复');
    const bin = resolveAgyBinary(cfg.binaryPath, this.portableAgy);
    const sandboxDir = this.getSandboxDir();

    const latest = [...req.messages].reverse().find((m) => m.role === 'user');
    const userText = latest?.text?.trim() || '（发送了一张图片）';

    let tempImagePath: string | null = null;
    if (latest?.imageDataUrl) {
      tempImagePath = writeTempImage(sandboxDir, latest.imageDataUrl);
    }

    // Include concise recent history when starting a fresh CLI conversation
    const recentContext =
      !req.sessionId && req.messages.length > 1
        ? req.messages
            .slice(-7, -1)
            .map((m) => `${m.role === 'user' ? '对方' : '露娜'}：${m.text}`)
            .join('\n')
        : '';

    const promptParts = [
      '请严格遵守以下角色与回复要求，不要读写或扫描当前目录之外的任何文件，直接回复对话内容：',
      req.systemPrompt,
    ];
    if (recentContext) {
      promptParts.push(`最近几轮对话参考：\n${recentContext}`);
    }
    if (tempImagePath) {
      promptParts.push(
        `对方同时附上了一张图片，已临时存放在当前空目录的 ${path.basename(tempImagePath)}，如有需要可直接查看后回答。`,
      );
    }
    promptParts.push(`对方刚才说：\n${userText}`);

    const args = ['-p', promptParts.join('\n\n'), '--output-format', 'stream-json'];
    if (model) {
      args.push('--model', model);
    }
    if (req.sessionId) {
      args.push('--conversation', req.sessionId);
    }

    const parser = new MoodStreamParser();
    let capturedSessionId = req.sessionId;
    let stderrText = '';

    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(bin, args, {
          cwd: sandboxDir,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stopped = false;
        const stop = (message: string) => {
          if (stopped) return;
          stopped = true;
          signal?.removeEventListener('abort', onAbort);
          reject(new Error(message));
          child.kill('SIGKILL');
        };
        const onAbort = () => stop('已取消回复');
        if (signal) {
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener('abort', onAbort, { once: true });
        }

        let lineBuf = '';
        let total = 0;
        let lineBytes = 0;
        const emitLine = (line: string, final = false) => {
          if (!line || stopped) return;
          let text: string | undefined;
          try {
            const event = extractDeltaFromJson(JSON.parse(line));
            if (event.sessionId && conversationId.test(event.sessionId)) capturedSessionId = event.sessionId;
            text = event.text;
          } catch {
            // Preserve plain text from older versions that ignore stream-json.
            text = final ? line : line + '\n';
          }
          if (text) {
            const parsed = parser.push(text);
            if (parsed.mood) onMood?.(parsed.mood);
            if (parsed.delta) onDelta(parsed.delta);
          }
        };
        child.stdout.setEncoding('utf-8');
        child.stdout.on('data', (chunk: string) => {
          if (stopped) return;
          total += Buffer.byteLength(chunk);
          if (total > streamLimit) return stop('agy 返回的内容过长，已停止读取。');
          let start = 0;
          while (start < chunk.length) {
            const end = chunk.indexOf('\n', start);
            const part = chunk.slice(start, end < 0 ? chunk.length : end);
            lineBytes += Buffer.byteLength(part);
            if (lineBytes > lineLimit) return stop('agy 返回的内容过长，已停止读取。');
            lineBuf += part;
            if (end < 0) break;
            emitLine(lineBuf.trim());
            lineBuf = '';
            lineBytes = 0;
            start = end + 1;
          }
        });

        child.stderr.setEncoding('utf-8');
        child.stderr.on('data', (chunk: string) => {
          if (stderrText.length < 4096) stderrText += chunk.slice(0, 4096 - stderrText.length);
        });

        child.on('error', (err) => {
          signal?.removeEventListener('abort', onAbort);
          stopped = true;
          const nodeErr = err as NodeJS.ErrnoException;
          if (nodeErr.code === 'ENOENT') {
            reject(new Error('未找到 Antigravity CLI（agy），请先安装后再切换此引擎。'));
          } else {
            reject(new Error('启动 Antigravity CLI 失败，请检查程序路径和使用权限。'));
          }
        });

        child.on('close', (code) => {
          signal?.removeEventListener('abort', onAbort);
          if (stopped) return;
          emitLine(lineBuf.trim(), true);
          stopped = true;

          if (code === 0) {
            resolve();
          } else {
            const safeReason = cliFailure(
              { code: code ?? undefined, stderr: stderrText },
              'version',
              `Antigravity CLI 异常退出（状态码 ${code ?? '未知'}），请确认已登录账号。`,
            );
            reject(new Error(safeReason));
          }
        });
      });

      const final = parser.flush();
      if (final.delta) onDelta(final.delta);

      return {
        fullText: final.fullText,
        mood: final.mood,
        reaction: final.reaction,
        sessionId: capturedSessionId,
      };
    } finally {
      if (tempImagePath) {
        fs.rmSync(tempImagePath, { force: true });
      }
    }
  }

  private async query(action: Query) {
    const bin = resolveAgyBinary(this.getSettings().agyCli.binaryPath, this.portableAgy);
    let cwd: string;
    try { cwd = this.getSandboxDir(); }
    catch { throw new AgyPathError('无法准备 agy 工作目录，请检查应用的写入权限'); }
    const version = action === 'version';
    const args = version ? ['--version'] : action === 'models' ? ['models'] : ['usage', '--json'];
    const query = execFileAsync(bin, args, {
      cwd,
      timeout: queryTimeoutMs[action],
      killSignal: 'SIGKILL',
      windowsHide: true,
    });
    // This command never receives input, even if the CLI probes stdin at startup.
    query.child?.stdin?.end();
    return (await query).stdout;
  }

  async listModels(): Promise<ModelCatalog> {
    try {
      return modelResult(await this.query('models'));
    } catch (error) {
      return { models: [], detail: cliFailure(error, 'models') };
    }
  }

  async checkHealth(): Promise<{ ok: boolean; detail: string }> {
    try {
      const stdout = await this.query('version');
      const version = stdout.match(/\bv?\d+\.\d+(?:\.\d+)?\b/)?.[0];
      return { ok: true, detail: 'agy 可运行' + (version ? '（' + version + '）' : '') + '，未查询额度' };
    } catch (error) {
      return { ok: false, detail: cliFailure(error, 'version') };
    }
  }

  async getUsageSummary(): Promise<AgyUsageSummary> {
    try {
      return { ...usageResult(await this.query('usage')), updatedAt: Date.now() };
    } catch (error) {
      return { available: false, summaryText: cliFailure(error, 'usage'), updatedAt: Date.now() };
    }
  }
}
