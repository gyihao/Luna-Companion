// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { app, dialog } from 'electron';
import { exampleBuild } from '../shared/public-repository.mjs';

export interface PortableState {
  portable: boolean;
  exeDir: string;
  dataDir: string;
  initMarkerPath: string;
  hadLocalState?: boolean;
}

let cachedState: PortableState | null = null;

export function isPortableMode(): boolean {
  if (exampleBuild) return false;
  if (cachedState) return cachedState.portable;
  const exeDir = path.dirname(app.getPath('exe'));
  return fs.existsSync(path.join(exeDir, 'portable.flag'));
}

/**
 * Must be called BEFORE app.requestSingleInstanceLock() so Electron's single-instance
 * mutex and userData directory are bound to <exeDir>/data in portable mode.
 */
export function initPortableUserData(): PortableState {
  const exeDir = path.dirname(app.getPath('exe'));
  const portable = !exampleBuild && fs.existsSync(path.join(exeDir, 'portable.flag'));
  if (portable) {
    const dataDir = path.join(exeDir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    if (!entry(dataDir)?.isDirectory()) throw Error('便携目录不可用');
    const hadLocalState = !!entry(path.join(dataDir, 'Local State'));
    app.setPath('userData', dataDir);
    cachedState = {
      portable: true,
      exeDir,
      dataDir,
      initMarkerPath: path.join(dataDir, 'portable-init.json'),
      hadLocalState,
    };
    return cachedState;
  }
  // A source checkout must never discover or migrate a regular user's profile.
  if (exampleBuild) {
    const demo = path.join(app.getPath('appData'), 'luna-companion-example');
    fs.mkdirSync(demo, { recursive: true });
    if (!entry(demo)?.isDirectory()) throw Error('示例资料目录不可用');
    const store = entry(path.join(demo, storeDir));
    if (store && !store.isDirectory()) throw Error('示例资料目录不可用');
    app.setPath('userData', demo);
  }
  const userData = app.getPath('userData');
  cachedState = {
    portable: false,
    exeDir,
    dataDir: userData,
    initMarkerPath: path.join(userData, 'portable-init.json'),
  };
  return cachedState;
}

const storeDir = 'sakurakoji-luna-pet-data';
const pendingState = '.luna-local-state.pending';
const firstStart = '.luna-first-start.pending';
const interrupted = '无法确认上次迁移是否完整。为保护资料，已停止启动。请保留当前目录和旧版原目录，另建空目录完整解压后重试。';
let firstStartOwner: string | undefined;

// Chromium may generate Local State before a first-run copy fails, or even
// on exit. On the next launch it would look like pre-existing protection.
// Record the empty start under the single-instance lock, before ready.
function checkFirstStart(state: PortableState, target: string) {
  if (!entry(state.dataDir)?.isDirectory() || fs.readdirSync(state.dataDir).some(name =>
    name === '.luna-migration' || name.startsWith('.luna-migration.interrupted-') ||
    (name.startsWith('portable-init.json.') && name.endsWith('.tmp')))) throw Error(interrupted);
  if (entry(state.initMarkerPath) || process.env.LUNA_SKIP_MIGRATE === '1') return;
  const file = path.join(state.dataDir, firstStart);
  if (entry(file)) {
    stamp(file);
    const owner = fs.readFileSync(file, 'utf8');
    if (owner === firstStartOwner) return;
    if (entry(target) || state.hadLocalState || !/^[a-f0-9-]{36}$/.test(owner)) throw Error(interrupted);
    // Clean rollback, no protection file, no published data. A fresh
    // consent dialog can safely run again.
    firstStartOwner = owner;
  } else if (!state.hadLocalState && !entry(target)) {
    const owner = randomUUID();
    fs.writeFileSync(file, owner, { flag: 'wx', mode: 0o600, flush: true });
    firstStartOwner = owner;
  }
}

export function preparePortableStartup(): boolean {
  try {
    initPortableUserData();
    return true;
  } catch {
    dialog.showErrorBox('露娜桌宠 · 无法准备资料目录',
      '请将便携版完整解压到可以写入的本机目录，检查剩余空间与文件夹权限后重试。');
    return false;
  }
}

function retryLocked(action: () => void) {
  const waits = [20, 60, 120];
  for (let attempt = 0; ; attempt++) {
    try { action(); return; } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (attempt >= waits.length || !['EBUSY', 'EPERM', 'EACCES'].includes(code ?? '')) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[attempt]);
    }
  }
}

function stateDigest(file: string) {
  stamp(file);
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// Called after acquiring the application lock and before Chromium becomes
// ready. Never overwrite a Local State that predated the approved import.
export function finishPortableMigration(): boolean {
  const state = cachedState;
  if (!state?.portable) return true;
  let verified = false;
  try {
    const target = path.join(state.dataDir, storeDir);
    checkFirstStart(state, target);
    const pending = path.join(target, pendingState);
    if (!entry(target)?.isDirectory() || !entry(pending)) return true;
    stamp(state.initMarkerPath);
    const marker = JSON.parse(fs.readFileSync(state.initMarkerPath, 'utf8'));
    if (marker?.version !== 1 || marker.migrated !== true || marker.copiedLocalState !== true ||
        marker.pendingDigest !== stateDigest(pending))
      throw Error('无法确认上次迁移');
    const current = path.join(state.dataDir, 'Local State');
    if (entry(current)) stamp(current);
    // Same volume. A blocked replacement leaves both files intact for retry.
    verified = true;
    retryLocked(() => fs.renameSync(pending, current));
    return true;
  } catch (error) {
    const busy = ['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException)?.code ?? '');
    dialog.showErrorBox('露娜桌宠 · 资料迁移尚未完成',
      verified || busy ? '请退出其他露娜程序，确认资料目录可写后重新启动。原资料仍然保留。' : interrupted);
    return false;
  }
}
const legacyFiles = new Set([
  'settings.json', 'history.json', 'chat-shared.json', 'remarks.json',
  'api-usage.json', 'api-usage-ledger.json', 'schedule.json', 'focus-timer.json',
  'journal-meta.json', 'shared-memory.sqlite', 'shared-memory.sqlite-wal', 'shared-memory.sqlite-journal',
  'luna-automatic.protected', 'luna-rollback.protected',
]);

function entry(file: string) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw Error('不迁移链接或联接点');
  return stat;
}

function stamp(file: string) {
  const stat = entry(file);
  if (!stat?.isFile() || stat.nlink !== 1) throw Error('旧资料文件异常');
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
}

function snapshot(dir: string) {
  if (!entry(dir)?.isDirectory()) throw Error('旧资料目录不可用');
  const names = fs.readdirSync(dir)
    .filter(name => legacyFiles.has(name) || /^chat-[0-9a-f]{64}\.json$/.test(name)).sort();
  if (!names.includes('settings.json')) throw Error('旧资料已改变');
  return names.map(name => [name, stamp(path.join(dir, name))] as const);
}

function mark(state: PortableState, info: Record<string, boolean | string>) {
  // No source directory, account names or tokens in the first-run marker.
  const temporary = state.initMarkerPath + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify({
      version: 1, ...info, createdAt: new Date().toISOString(),
    }), { flag: 'wx', mode: 0o600, flush: true });
    if (entry(state.initMarkerPath)) throw Error('初始化标记已存在');
    retryLocked(() => fs.renameSync(temporary, state.initMarkerPath));
    if (firstStartOwner) {
      const file = path.join(state.dataDir, firstStart);
      try {
        stamp(file);
        if (fs.readFileSync(file, 'utf8') === firstStartOwner) retryLocked(() => fs.rmSync(file));
      } catch { /* The completed marker takes precedence after a crash. */ }
      firstStartOwner = undefined;
    }
  } finally {
    try { retryLocked(() => fs.rmSync(temporary, { force: true })); } catch { /* Never roll back a committed marker. */ }
  }
}

function copyLegacy(state: PortableState, legacyRoot: string, target: string) {
  const source = path.join(legacyRoot, storeDir);
  const staging = path.join(state.dataDir, '.luna-migration');
  const oldState = path.join(legacyRoot, 'Local State');
  // The dialog can be open for a long time. Recheck before touching anything.
  if (!entry(legacyRoot)?.isDirectory() || entry(target) || entry(state.initMarkerPath)) throw Error('迁移目标已改变');
  const inputs = snapshot(source);
  fs.mkdirSync(staging, { mode: 0o700 });
  let pendingDigest: string | undefined;
  let published = false;
  try {
    for (const [name] of inputs) {
      const src = path.join(source, name);
      const dest = path.join(staging, name);
      if (name === 'settings.json') {
        // Never persist secrets from very old, pre-safeStorage settings again.
        const settings = JSON.parse(fs.readFileSync(src, 'utf8'), (key, value) => key === 'apiKey' ? '' : value);
        if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('旧设置无法识别');
        fs.writeFileSync(dest, JSON.stringify(settings, null, 2), { flag: 'wx', mode: 0o600 });
      } else {
        fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
      }
    }
    // Chromium may create or rewrite Local State while the dialog is open.
    // Stage the approved source with the store; install it before next ready.
    if (!state.hadLocalState && entry(oldState)) {
      const before = stamp(oldState);
      const pending = path.join(staging, pendingState);
      fs.copyFileSync(oldState, pending, fs.constants.COPYFILE_EXCL);
      pendingDigest = stateDigest(pending);
      if (pendingDigest !== stateDigest(oldState) || before !== stamp(oldState)) throw Error('旧系统保护信息已改变');
    }
    if (entry(target) || JSON.stringify(inputs) !== JSON.stringify(snapshot(source))) throw Error('迁移期间资料已改变');
    retryLocked(() => fs.renameSync(staging, target));
    published = true;
    mark(state, { migrated: true, copiedLocalState: !!pendingDigest, ...(pendingDigest ? { pendingDigest } : {}) });
    return !!pendingDigest;
  } catch (error) {
    // Only undo our fresh staging directory. If a lock persists, leave the
    // source and any published data untouched rather than masking the failure.
    try {
      if (published) retryLocked(() => fs.renameSync(target, staging));
      if (entry(staging)?.isDirectory()) {
        try { retryLocked(() => fs.rmSync(staging, { recursive: true, force: true })); }
        catch { fs.renameSync(staging, staging + '.interrupted-' + randomUUID()); }
      }
    } catch { /* Keep unknown remnants for manual recovery. */ }
    throw error;
  }
}

/**
 * Runs inside app.whenReady() BEFORE new LunaStore().
 * Returns true if this process must stop (relaunch or failed migration).
 */
export async function maybeMigrateLegacyUserData(): Promise<boolean> {
  const state = cachedState ?? initPortableUserData();
  if (!state.portable) return false;
  if (process.env.LUNA_SKIP_MIGRATE === '1') return false;
  try {
    const target = path.join(state.dataDir, storeDir);
    checkFirstStart(state, target);
    const existing = entry(target);
    if (existing && !existing.isDirectory()) throw Error('便携资料目录不可用');
    if (existing && entry(path.join(target, pendingState))) throw Error(interrupted);
    if (entry(state.initMarkerPath)) return false;
    if (existing) {
      mark(state, { existingData: true });
      return false;
    }
    const appData = process.env.APPDATA;
    const legacyRoot = appData && path.isAbsolute(appData) && !/^[\\/]{2}/.test(appData)
      ? path.join(appData, 'sakurakoji-luna-pet') : undefined;
    if (!legacyRoot || !entry(legacyRoot)?.isDirectory() ||
        !entry(path.join(legacyRoot, storeDir))?.isDirectory() ||
        !entry(path.join(legacyRoot, storeDir, 'settings.json'))?.isFile()) {
      mark(state, { fresh: true });
      return false;
    }
    const res = await dialog.showMessageBox({
      type: 'question',
      title: '露娜桌宠 · 便携版首次启动',
      message: '检测到旧版露娜资料，是否复制到当前便携目录？',
      detail: '请先退出旧版。复制将保留原目录，并沿用设置、权限、聊天、账本和手账等资料。桥接令牌和明文密钥不会复制，部分密钥可能需要重新填写。',
      buttons: ['复制旧资料并启动', '作为全新空白版启动'],
      defaultId: 1, cancelId: 1, noLink: true,
    });
    if (res.response !== 0) {
      mark(state, { fresh: true, declinedLegacy: true });
      return false;
    }
    if (!copyLegacy(state, legacyRoot, target)) return false;
  } catch {
    dialog.showErrorBox('露娜桌宠 · 资料初始化未完成',
      '为保护资料，已停止启动。请退出旧版，检查磁盘空间和写入权限。若复制曾中断，请保留当前目录，另建空目录解压后重试。');
    app.exit(1);
    return true;
  }
  // Do not undo a committed import if the OS cannot restart this process.
  try {
    app.relaunch();
  } catch {
    dialog.showErrorBox('露娜桌宠 · 资料已复制', '请手动重新启动露娜桌宠以加载系统保护信息。');
  }
  app.exit(0);
  return true;
}

export function getBridgePointerPath(): string | null {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData || !path.isAbsolute(localAppData) || /^[\\/]{2}/.test(localAppData)) return null;
  return path.join(localAppData, exampleBuild ? 'LunaCompanionExample' : 'LunaCompanion', 'bridge-runtime.json');
}

let pointerOwner: string | undefined;
let refreshTimer: ReturnType<typeof setInterval> | undefined;

function readPointer(file: string) {
  if (!entry(file)) return;
  stamp(file);
  const raw = fs.readFileSync(file, 'utf8');
  const value = JSON.parse(raw);
  if (value?.version !== 1 || !Number.isSafeInteger(value.pid) || value.pid < 1 || value.pid > 0x7fffffff)
    throw Error('桥接信息不可用');
  return { raw, pid: value.pid as number, inactive: value.listening === false,
    ours: value.pid === process.pid && value.owner === pointerOwner };
}

function refreshPointer(pointerPath: string, dataDir: string, port: number, owner: string): void {
  if (owner !== pointerOwner) return;
  try {
    fs.mkdirSync(path.dirname(pointerPath), { recursive: true });
    const previous = readPointer(pointerPath);
    if (previous && !previous.inactive && previous.pid !== process.pid) {
      try {
        process.kill(previous.pid, 0); // Probe only. Never displace a live owner, even after sleep.
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return;
      }
    }
    const payload = JSON.stringify({
      version: 1,
      listening: true,
      pid: process.pid,
      owner,
      exePath: app.getPath('exe'),
      dataDir,
      port,
      tokenPath: path.join(dataDir, 'bridge-token'),
      updatedAt: new Date().toISOString(),
    });
    // Two copies may notice the same dead owner simultaneously. Only one
    // can stage a replacement for this exact revision. A crash while staging
    // leaves a claim that expires with the lease.
    const takeover = previous && !previous.ours;
    const tmp = pointerPath + '.tmp.' + (takeover
      ? createHash('sha256').update(previous.raw).digest('hex') : randomUUID());
    if (takeover) {
      const stale = entry(tmp);
      if (stale?.isFile() && stale.nlink === 1 && Date.now() - stale.mtimeMs > 15 * 60_000)
        fs.rmSync(tmp);
    }
    fs.writeFileSync(tmp, payload, { flag: 'wx', mode: 0o600 });
    try {
      if (owner !== pointerOwner) return;
      if (!previous) {
        // Atomically claim an empty slot without replacing a concurrent winner.
        fs.copyFileSync(tmp, pointerPath, fs.constants.COPYFILE_EXCL);
      } else if (readPointer(pointerPath)?.raw === previous.raw) {
        fs.renameSync(tmp, pointerPath);
      }
    } finally {
      try { fs.rmSync(tmp, { force: true }); } catch { /* Own temporary file only. */ }
    }
  } catch {
    // Non-fatal: bridge pointer is best-effort discovery metadata.
  }
}

export function syncBridgeRuntimePointer(enabled: boolean, dataDir: string, port: number): void {
  if (!enabled || !Number.isInteger(port) || port < 1024 || port > 65535) return clearBridgeRuntimePointer();
  const pointerPath = getBridgePointerPath();
  if (!pointerPath) return;
  if (refreshTimer) clearInterval(refreshTimer);
  // One identity per successful bind. An overdue tick from a closed server
  // must not publish its old port after the replacement takes over.
  const owner = pointerOwner = randomUUID();
  const refresh = () => refreshPointer(pointerPath, dataDir, port, owner);
  refresh();
  // Enabled only. An overdue tick refreshes the lease after resume.
  refreshTimer = setInterval(refresh, 5 * 60_000);
  refreshTimer.unref();
}

export function clearBridgeRuntimePointer(): void {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = undefined;
  const owner = pointerOwner;
  if (!owner) return;
  const pointerPath = getBridgePointerPath();
  try {
    if (pointerPath) retryLocked(() => {
      if (owner === pointerOwner && readPointer(pointerPath)?.ours) fs.unlinkSync(pointerPath);
    });
  } catch {
    // An open reader can block removal on Windows. If still ours and
    // writable, invalidate the lease in place without retaining an endpoint.
    try {
      const previous = pointerPath && readPointer(pointerPath);
      if (pointerPath && owner === pointerOwner && previous && previous.ours) {
        const inactive = JSON.stringify({ version: 1, pid: process.pid, owner, listening: false });
        fs.writeFileSync(pointerPath, inactive.padEnd(Buffer.byteLength(previous.raw)), { flag: 'r+', encoding: 'utf8' });
      }
    } catch { /* Expiry and the process check remain as last resorts. */ }
  }
  if (pointerOwner === owner) pointerOwner = undefined;
}
