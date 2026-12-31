// SPDX-License-Identifier: MPL-2.0
import { lstat, readFile } from 'node:fs/promises';
import { join, resolve, isAbsolute } from 'node:path';

const exampleBuild = true;

async function readBridgeRuntimePointer() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData || !isAbsolute(localAppData) || /^[\\/]{2}/.test(localAppData)) return;
  try {
    const pointer = join(localAppData, 'LunaCompanionExample', 'bridge-runtime.json');
    const raw = await readFile(pointer, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.version !== 1 || parsed.listening !== true || typeof parsed.owner !== 'string' ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(parsed.owner) ||
        typeof parsed.dataDir !== 'string' || typeof parsed.tokenPath !== 'string') return;
    const port = parsed.port;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
    const localPath = value => isAbsolute(value) && !/^[\\/]{2}/.test(value) &&
      (process.platform !== 'win32' || /^[a-z]:[\\/]/i.test(value));
    if (!localPath(parsed.dataDir) || !localPath(parsed.tokenPath)) return;
    const tokenFile = join(resolve(parsed.dataDir), 'bridge-token');
    if (resolve(parsed.tokenPath) !== tokenFile) return;
    if (exampleBuild) {
      const roaming = process.env.APPDATA;
      if (!roaming || !localPath(roaming)) return;
      const home = join(roaming, 'luna-companion-example');
      const store = join(home, 'sakurakoji-luna-pet-data');
      if (resolve(parsed.dataDir) !== resolve(store) ||
          !(await lstat(home)).isDirectory() || !(await lstat(store)).isDirectory()) return;
      const tokenInfo = await lstat(tokenFile);
      if (!tokenInfo.isFile() || tokenInfo.nlink !== 1) return;
    }
    const age = Date.now() - Date.parse(parsed.updatedAt);
    if (typeof parsed.updatedAt !== 'string' || !Number.isFinite(age) || age < -60_000 || age > 15 * 60_000 ||
        !Number.isSafeInteger(parsed.pid) || parsed.pid < 1 || parsed.pid > 0x7fffffff ||
        !process.kill(parsed.pid, 0)) return;
    const token = (await readFile(tokenFile, 'utf8')).trim();
    // The listener can close or change ports during either asynchronous read.
    if (!/^[a-f0-9]{32,128}$/i.test(token) || await readFile(pointer, 'utf8') !== raw) return;
    return { token, port, owner: parsed.owner };
  } catch {
    // An absent or rejected record grants no permission to try a legacy port.
    return;
  }
}

export function localEndpoint(raw, path) {
  if (!raw) return;
  try {
    const url = new URL(raw.includes('://') ? raw : 'http://' + raw);
    if (!['http:', 'https:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash ||
        (url.pathname !== '/' && url.pathname !== path)) return;
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    url.pathname = path;
    return url.href;
  } catch {
    return;
  }
}

export async function resolveBridge() {
  const token = process.env.LUNA_EXAMPLE_BRIDGE_TOKEN?.trim();
  const endpoint = process.env.LUNA_EXAMPLE_BRIDGE_URL?.trim();
  if (token || endpoint) {
    // Manual overrides are a separate pair. Never redirect a discovered
    // credential to a custom URL, or a manual token to a discovered port.
    if (!token || !/^[a-f0-9]{32,128}$/i.test(token)) return;
    const url = localEndpoint(endpoint || 'http://127.0.0.1:17422', '/bridge/antigravity');
    if (url) return { token, url };
    return;
  }
  const runtime = await readBridgeRuntimePointer();
  if (runtime) return { token: runtime.token, url: 'http://127.0.0.1:' + runtime.port + '/bridge/antigravity',
    owner: runtime.owner };
}

export async function bridgeConnection() {
  const bridge = await resolveBridge();
  if (bridge) return { token: bridge.token, url: bridge.url };
}
