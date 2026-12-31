// SPDX-License-Identifier: MPL-2.0
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import type { GameChoiceSource, GameEntry } from '../shared/entertainment';
import type { LunaSettings } from '../shared/types';
import { normalizePrivateApps, normalizeQuietApps } from '../shared/quiet-apps';

declare const __LUNA_HELPER_DIR__: string;
type Preferences = Pick<LunaSettings['watchers'], 'privateApps' | 'appQuietEnabled' | 'quietApps'>;
type Request = { source: GameChoiceSource; exclude: string[]; quiet: string[]; pid: number };

function restrictions(prefs: Preferences) {
  const exclude = normalizePrivateApps(prefs.privateApps);
  const rules = prefs.appQuietEnabled ? prefs.quietApps : [];
  const quiet = normalizeQuietApps(rules);
  if (!exclude || !Array.isArray(rules) || rules.length !== quiet.length) throw Error('请先检查隐私与免打扰名单');
  return { exclude, quiet: quiet.map(item => item.exe) };
}

// One bounded request per explicit click. This helper has no live watcher
// and accepts neither a path nor a command from the renderer.
async function readChoices(request: Request): Promise<unknown> {
  if (process.platform !== 'win32') return [];
  const folder = typeof __LUNA_HELPER_DIR__ === 'string' ? __LUNA_HELPER_DIR__ : '';
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(__dirname, folder, 'desktop-sense.exe'), ['--choices'], {
      cwd: __dirname, windowsHide: true, timeout: 12_000, env: { SystemRoot: process.env.SystemRoot },
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let data = '';
    const fail = () => {
      if (child.exitCode === null && !child.killed) child.kill();
      reject(Error('无法查找游戏'));
    };
    child.once('error', fail);
    child.stdin.once('error', fail);
    child.stdout.once('error', fail);
    child.stdout.setEncoding('utf8').on('data', text => {
      if (data.length + text.length > 1024 * 1024) fail();
      else data += text;
    });
    child.once('close', code => {
      if (code !== 0) return fail();
      try { resolve(JSON.parse(data)); } catch { fail(); }
    });
    child.stdin.end(JSON.stringify(request) + '\n');
  });
}

export function registerGameChoices(ipc: Pick<IpcMain, 'handle'>, settings: () => Preferences,
  allowed: (event: IpcMainInvokeEvent) => boolean, read = readChoices) {
  let busy = false;
  ipc.handle('luna:game-choices', async (event, source: unknown): Promise<GameEntry[]> => {
    if (!allowed(event) || busy || (source !== 'recent' && source !== 'running' && source !== 'steam'))
      throw Error('无法查询游戏');
    const request = { source, pid: process.pid, ...restrictions(settings()) } satisfies Request;
    busy = true;
    try {
      const values = await read(request);
      if (!allowed(event) || !Array.isArray(values) || values.length > 2048) return [];
      const { exclude, quiet } = restrictions(settings());
      const seen = new Set([...request.exclude, ...request.quiet, ...exclude, ...quiet].map(exe => exe.toUpperCase()));
      const choices: GameEntry[] = [];
      for (const item of source === 'recent' ? values.slice(0, 1) : values) {
        const exe = normalizePrivateApps([item?.exe])?.[0];
        if (!exe || seen.has(exe.toUpperCase())) continue;
        seen.add(exe.toUpperCase());
        const name = source === 'steam' && typeof item.name === 'string' && item.name.length <= 40 &&
          !/[\p{C}\p{Zl}\p{Zp}\\/]/u.test(item.name) ? item.name.trim() : '';
        choices.push({ exe, name });
      }
      return choices.sort((a, b) => (a.name || a.exe).localeCompare(b.name || b.exe, 'zh-CN'));
    } finally { busy = false; }
  });
}
