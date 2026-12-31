// SPDX-License-Identifier: MPL-2.0
import { sameGenerationPolicy } from './generation-policy';
import { compatibleEndpoint, shouldPauseSharing } from '../shared/endpoint';
import { normalizeBudget, type ApiUsage, type UsageLedgerFile } from '../shared/api-budget';
import { normalizeChatContext } from '../shared/chat-context';
import { legacyRouteRemarks, routeRemarks } from '../shared/remark-routing';
import { normalizeEngines, normalizePrimaryPrices, sameCompatTarget, type CompatConfig } from '../shared/engines';
import { choiceSources, mayRecallForChoice, mayShareMemory, memoryAccess, memorySources, normalizeMemoryPolicy } from '../shared/memory-policy';
import { normalizeAutonomy } from '../shared/autonomy';
import { normalizeFurniture } from '../shared/furniture';
import { journalPreferences } from '../shared/journal';
import { restrictions } from '../shared/pauses';
import { firstRun, normalizeGuide } from '../shared/guide';
import { mergeSettings } from '../shared/settings-draft';
import { normalizeManor } from '../shared/manor';
import { normalizeCompanionship } from '../shared/companionship';
import { normalizeEntertainment } from '../shared/entertainment';
import { normalizeRemarks, type Remark } from '../shared/remarks';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { app, safeStorage } from 'electron';
import { normalizeChatter } from '../shared/chatter';
import { normalizeFocusPreferences } from '../shared/focus-timer';
import { normalizePrivateApps, normalizeQuietApps } from '../shared/quiet-apps';
import { normalizeScales } from '../shared/stage';
import { storedSize } from '../shared/desktop-stage';
import { normalizeLifeIntervals } from '../shared/life-intervals';
import { normalizeClockTime, parseTimeMinutes } from '../shared/time-window';
import {
  DEFAULT_SETTINGS,
  normalizeAwayMinutes,
  normalizePosture,
  type ChatMessage,
  type ChatSnapshot,
  type LunaSettings,
  type PanelSide,
} from '../shared/types';

const MAX_HISTORY_ITEMS = 80;
const MAX_STORED_IMAGES = 10;

export type StoredFocusTimer =
  | { phase: 'ready' | 'finished' }
  | { phase: 'focus' | 'rest'; deadline: number }
  | { phase: 'focus' | 'rest'; remainingMs: number };

interface Thread {
  threadId: string;
  messages: (ChatMessage & { profile?: string })[];
  agySessionId?: string;
}

type Secret = {
  apiKey: string; apiKeyEnc?: string; hasApiKey?: boolean; apiKeyLocked?: boolean; baseUrl?: string;
};
type StoredSettings = LunaSettings & {
  gemini: LunaSettings['gemini'] & Secret;
  openaiCompat: CompatConfig & Secret;
  // Only on disk while unrelated settings (e.g. first-run welcome) are
  // being saved after the original retention preferences were lost.
  remarksRecovery?: true;
};
type Position = NonNullable<LunaSettings['appearance']['windowPosition']>;

function coordinates(x: number, y: number) {
  if (![x, y].every(n => Number.isFinite(n) && Math.round(n) >= -2147483648 && Math.round(n) <= 2147483647)) return;
  return { x: Math.round(x), y: Math.round(y) };
}

function windowPosition(raw?: Position): Position | undefined {
  const point = raw && coordinates(raw.x, raw.y);
  if (!point || !raw) return;
  const { side } = raw;
  return { ...point, ...((side === 'left' || side === 'right') && { side }), ...storedSize(raw) };
}

function normalizePosition(appearance: Partial<LunaSettings['appearance']>) {
  const position = windowPosition(appearance.windowPosition);
  if (position) appearance.windowPosition = position;
  else delete appearance.windowPosition;
}

// Keep encrypted keys indexed by stable slot, not the visible row or provider.
function credentials(settings: LunaSettings) {
  const slots = new Map<string, Secret>([
    ['gemini', settings.gemini],
    ['compat:' + (settings.engines?.currentId ?? 'primary'), settings.openaiCompat],
  ]);
  for (const p of settings.engines?.profiles ?? []) slots.set('compat:' + p.id, p.config);
  return slots;
}

function normalizeAppearanceExtras(appearance: Partial<LunaSettings['appearance']>) {
  const asahiMode: 'smart' | 'off' = appearance.asahiMode === 'off' || appearance.asahiEnabled === false
    ? 'off'
    : 'smart';
  const asahiEnabled = asahiMode !== 'off';
  const asahiAlwaysCount = Math.min(3, Math.max(1, Math.round(Number(appearance.asahiAlwaysCount) || 1)));
  const asahiChatAvatar = appearance.asahiChatAvatar !== false;
  const miniTimerWidget = appearance.miniTimerWidget !== false;
  const rawPinned = appearance.miniTimerPinned;
  const miniTimerPinned = rawPinned && typeof rawPinned === 'object' &&
    Number.isFinite(rawPinned.x) && Number.isFinite(rawPinned.y)
    ? { x: Math.round(rawPinned.x), y: Math.round(rawPinned.y) }
    : null;
  const autoStart = appearance.autoStart === true;
  const edgePeekEnabled = appearance.edgePeekEnabled === true;
  const globalHotkey = typeof appearance.globalHotkey === 'string'
    ? appearance.globalHotkey.trim() : DEFAULT_SETTINGS.appearance.globalHotkey;
  return { asahiMode, asahiEnabled, asahiAlwaysCount, asahiChatAvatar, miniTimerWidget, miniTimerPinned,
    autoStart, edgePeekEnabled, globalHotkey };
}

function desktopPreferences(value?: Partial<LunaSettings['watchers']>, previousPrivateApps: string[] = []) {
  const privateApps = normalizePrivateApps(value?.privateApps === undefined ? previousPrivateApps : value.privateApps);
  const foregroundEnabled = value?.foregroundEnabled === true && privateApps !== undefined;
  const lateNightStart = normalizeClockTime(value?.lateNightStart ?? value?.lateNightHour, '23:00');
  const lateNightEnd = normalizeClockTime(value?.lateNightEnd, '05:00');
  const lateNightHour = Math.floor(parseTimeMinutes(lateNightStart, 23 * 60) / 60);
  const rawInterval = value?.lateNightIntervalMinutes;
  let lateNightIntervalMinutes = 45;
  if (rawInterval !== undefined) {
    const n = Math.round(Number(rawInterval));
    if (Number.isFinite(n)) {
      lateNightIntervalMinutes = n <= 0 ? 0 : Math.min(240, Math.max(10, n));
    }
  }
  const quietScheduleEnabled = value?.quietScheduleEnabled === true;
  const quietScheduleStart = normalizeClockTime(value?.quietScheduleStart, '01:00');
  const quietScheduleEnd = normalizeClockTime(value?.quietScheduleEnd, '07:00');
  const port = value?.bridgePort;
  return {
    ...normalizeFocusPreferences(value),
    codexEnabled: value?.codexEnabled === true,
    antigravityEnabled: value?.antigravityEnabled === true,
    bridgePort: typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535
      ? port : DEFAULT_SETTINGS.watchers.bridgePort,
    scheduleEnabled: value?.scheduleEnabled === true,
    quietMode: value?.quietMode === true,
    lockQuietEnabled: typeof value?.lockQuietEnabled === 'boolean'
      ? value.lockQuietEnabled : DEFAULT_SETTINGS.watchers.lockQuietEnabled,
    fullscreenQuietEnabled: typeof value?.fullscreenQuietEnabled === 'boolean'
      ? value.fullscreenQuietEnabled : DEFAULT_SETTINGS.watchers.fullscreenQuietEnabled,
    appQuietEnabled: value?.appQuietEnabled === true,
    quietApps: normalizeQuietApps(value?.quietApps),
    quietScheduleEnabled,
    quietScheduleStart,
    quietScheduleEnd,
    lateNightStart,
    lateNightEnd,
    lateNightHour,
    lateNightIntervalMinutes,
    awayEnabled: value?.awayEnabled === undefined ? DEFAULT_SETTINGS.watchers.awayEnabled : value.awayEnabled === true,
    awayMinutes: normalizeAwayMinutes(value?.awayMinutes),
    mediaEnabled: value?.mediaEnabled === true,
    foregroundEnabled,
    windowTitleEnabled: foregroundEnabled && value?.windowTitleEnabled === true,
    privateApps: privateApps ?? previousPrivateApps,
  };
}

function canEncrypt(): boolean {
  try {
    return typeof safeStorage?.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function encryptKey(value: string): string {
  if (canEncrypt()) {
    try {
      const encrypted = safeStorage.encryptString(value).toString('base64');
      if (encrypted) return encrypted;
    } catch { /* Do not expose the error or the submitted key over IPC. */ }
  }
  throw new Error('系统加密暂不可用，未保存设置。请恢复系统加密后重试。');
}

function sameAddress(left: Secret | undefined, right: Secret): left is Secret {
  // A path can be case sensitive even on the same host.
  return !!left && left.baseUrl === right.baseUrl;
}

function checkEndpoint(config: Secret) {
  // A base URL is visible to panels and written verbatim. Keep credentials
  // and query strings out of that field, including in unsaved discovery.
  if (config.baseUrl) compatibleEndpoint(config.baseUrl);
}

function stripTransientFields(settings: LunaSettings): StoredSettings {
  const clean = structuredClone(settings);
  delete clean.remarkRetentionPending;
  for (const config of credentials(clean).values()) {
    delete config.hasApiKey;
    delete config.apiKeyLocked;
    delete config.apiKeyEnc;
  }
  return clean;
}

// The profile key hashes the decrypted provider config without UI/ciphertext
// fields so DPAPI re-encryption never orphans existing chat threads.
function profileKey(settings: LunaSettings): string {
  const clean = stripTransientFields(settings);
  const kind = clean.activeProvider;
  const config = kind === 'gemini-api' ? clean.gemini
    : kind === 'openai-compat' ? clean.openaiCompat
    : kind === 'agy-cli' ? clean.agyCli
    : {};
  const fields = Object.entries(config)
    .filter(([k]) => !(kind === 'gemini-api' && k === 'thinkingLevel'))
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256').update(JSON.stringify([kind, fields])).digest('hex');
}

// Old per-scene choices stay visible for reference. No saved route may
// silently direct a request or transfer a grant to the newly unified model.
function migrateRoutes(settings: LunaSettings) {
  const old = settings.remarks.routes;
  if (!old || !Object.keys(old).length) return;
  settings.engines ??= normalizeEngines();
  settings.engines.legacy = old;
  const changed = (['idle', 'work', 'music'] as const).some(scene =>
    profileKey(legacyRouteRemarks(settings, scene)) !== profileKey(routeRemarks(settings, scene)));
  if (changed) pauseRemarks(settings);
  settings.remarks.routes = {};
}

function autonomyFor(s: LunaSettings, changed = false) {
  const prefs = normalizeAutonomy(s.autonomy, changed);
  if (prefs.recall && !choiceSources.some(source => mayRecallForChoice(s, source))) {
    prefs.recall = false;
  }
  return prefs;
}

function journalFor(s: LunaSettings) {
  const prefs = journalPreferences(s.journal);
  // A temporary sharing pause retains existing choices. A clock preference
  // alone never grants permission to write or use a source.
  const allowed = memorySources.some(source => mayShareMemory(s, source, 'diary', 'primary') ||
    (s.guide?.pauseShare && memoryAccess(s, source).remember && s.memoryPolicy?.[source]?.share.includes('diary')));
  return allowed ? prefs : { ...prefs, diary: false, essay: false };
}

function pauseRemarks({ remarks }: LunaSettings) {
  remarks.online = remarks.shareWork = remarks.shareMedia = remarks.shareGame = false;
  remarks.shareCodexSteps = remarks.shareCodexContext = false;
}

// existsSync also returns false on access errors. Only a missing file may
// select first-run defaults or fall back to a legacy chat.
function readOptional(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
    throw error;
  }
}

function backupCorruptFile(file: string) {
  // A failed quarantine must stop startup, not authorize a replacement.
  fs.renameSync(file, `${file}.corrupt-${Date.now()}-${randomUUID()}`);
}

// Copy before replacing the live file. A failed backup or interrupted repair
// must not make a missing ledger look like a fresh budget.
function preserveDamagedFile(file: string) {
  fs.copyFileSync(file, `${file}.corrupt-${Date.now()}-${randomUUID()}`, fs.constants.COPYFILE_EXCL);
}

// Entries are flat JSON objects. Recover only complete rows in the original
// array prefix, without treating commas or braces inside quoted text as data.
function completeRemarks(text: string): Remark[] {
  const rows: Remark[] = [];
  const input = text.trimStart();
  if (!input.startsWith('[')) return rows;
  let start = 1, quoted = false;
  for (let i = start; i < input.length; i++) {
    const ch = input[i];
    if (quoted && ch === '\\') { i++; continue; }
    if (ch === '"') quoted = !quoted;
    if (quoted || ch !== '}') continue;
    try {
      const row = JSON.parse(input.slice(start, i + 1));
      if (!row || typeof row !== 'object' || Array.isArray(row)) break;
      rows.push(row);
    } catch { break; }
    while (/\s/.test(input[i + 1] ?? '')) i++;
    if (input[++i] !== ',') break;
    start = i + 1;
  }
  return rows;
}

export class LunaStore {
  private readonly dataDir: string;
  private readonly settingsPath: string;
  private readonly legacyPath: string;
  private readonly bridgeTokenPath: string;
  private historyPath: string;
  private settings: LunaSettings;
  private generationRevision = 0;

  // A streaming token only needs an integer check, not a copy of every key.
  get generationVersion() { return this.generationRevision; }
  private thread: Thread;
  private rawEncrypted = new Map<string, string>();
  private locked = new Set<string>();
  private bridgeToken = '';
  private hasSettingsFile = false;
  private protectOldRemarks = false;
  get remarkRetentionKnown() { return !this.protectOldRemarks; }

  constructor() {
    this.dataDir = path.join(app.getPath('userData'), 'sakurakoji-luna-pet-data');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.settingsPath = path.join(this.dataDir, 'settings.json');
    this.bridgeTokenPath = path.join(this.dataDir, 'bridge-token');
    // Pre-isolation messages have no reliable destination. Never import them
    // into a live thread or resume the old shared CLI session in meta.json.
    this.legacyPath = path.join(this.dataDir, 'history.json');
    this.settings = this.loadSettings();
    // A first run has no history. If settings were lost, the default seven
    // days / 100 lines are not a policy for the existing transcript.
    if (!this.hasSettingsFile) {
      const remarks = path.join(this.dataDir, 'remarks.json');
      this.protectOldRemarks = typeof fs.statSync === 'function'
        ? !!fs.statSync(remarks, { throwIfNoEntry: false }) : readOptional(remarks) !== undefined;
    }
    this.historyPath = path.join(this.dataDir, 'chat-shared.json');
    this.thread = this.loadThread(this.historyPath) ?? this.loadThread(this.threadPath(this.settings))
      ?? { threadId: randomUUID(), messages: [] };
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getMemoryPath(): string {
    return path.join(this.dataDir, 'shared-memory.sqlite');
  }

  getSettings(): LunaSettings {
    return structuredClone(this.settings);
  }

  readApiUsage(): unknown {
    const file = path.join(this.dataDir, 'api-usage.json');
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      if (error instanceof SyntaxError) return null;
      throw error;
    }
  }

  blockCorruptUsage(blockedOn: string) {
    const file = path.join(this.dataDir, 'api-usage.json');
    preserveDamagedFile(file);
    this.writeJsonAtomic(file, { blockedOn });
  }

  saveApiUsage(value: ApiUsage) {
    this.writeJsonAtomic(path.join(this.dataDir, 'api-usage.json'), value);
  }

  readApiLedger(): unknown {
    const file = path.join(this.dataDir, 'api-usage-ledger.json');
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      if (error instanceof SyntaxError) return null;
      throw error;
    }
  }

  blockCorruptLedger(blockedOn: string, days: UsageLedgerFile['days'] = {}) {
    const file = path.join(this.dataDir, 'api-usage-ledger.json');
    preserveDamagedFile(file);
    this.writeJsonAtomic(file, { version: 2, blockedOn, days });
  }

  saveApiLedger(value: unknown) {
    this.writeJsonAtomic(path.join(this.dataDir, 'api-usage-ledger.json'), value);
  }

  readRemarks(): unknown {
    const file = path.join(this.dataDir, 'remarks.json');
    const text = readOptional(file);
    if (text === undefined) return [];
    let recovered: Remark[] = [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
    } catch { recovered = completeRemarks(text); }
    preserveDamagedFile(file);
    this.writeJsonAtomic(file, recovered);
    return recovered;
  }

  saveRemarks(entries: Remark[]) {
    const file = path.join(this.dataDir, 'remarks.json');
    if (entries.length) this.writeJsonAtomic(file, entries);
    else {
      fs.rmSync(file, { force: true });
      fs.rmSync(file + '.tmp', { force: true });
    }
  }

  // Keep private entries out of the settings, chat and panel bootstrap data.
  readSchedule(): unknown {
    const file = path.join(this.dataDir, 'schedule.json');
    try {
      return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, items: [] };
      throw new Error('无法读取本机日程');
    }
  }

  saveSchedule(items: readonly unknown[]) {
    this.writeJsonAtomic(path.join(this.dataDir, 'schedule.json'), { version: 1, items });
  }

  // The current round belongs to the desktop, never a provider or a chat.
  readFocusTimer(): unknown {
    const file = path.join(this.dataDir, 'focus-timer.json');
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch {
      return null;
    }
  }

  saveFocusTimer(value: StoredFocusTimer | null): void {
    const file = path.join(this.dataDir, 'focus-timer.json');
    if (value === null) {
      fs.rmSync(file, { force: true });
      fs.rmSync(`${file}.tmp`, { force: true });
      return;
    }
    this.writeJsonAtomic(file, value);
  }

  // Renderer-safe projection: never exposes decrypted API keys across IPC.
  getPublicSettings(): LunaSettings {
    const pub = structuredClone(this.settings);
    if (this.protectOldRemarks) pub.remarkRetentionPending = true;
    for (const [slot, config] of credentials(pub)) {
      config.hasApiKey = Boolean(config.apiKey || this.rawEncrypted.has(slot));
      config.apiKey = '';
      if (this.locked.has(slot)) config.apiKeyLocked = true;
    }
    return pub;
  }

  resolveDraftSettings(draft: Partial<LunaSettings>): LunaSettings {
    const base = this.getPublicSettings();
    if (draft.engines?.revision !== undefined && draft.engines.revision !== base.engines?.revision) {
      throw new Error('模型或授权已更改，请重新打开偏好设置。');
    }
    const merged = mergeSettings(base, draft);
    merged.engines = normalizeEngines(merged.engines);
    normalizePrimaryPrices(base, merged, draft);
    // Position belongs to the draggable pet, never to an older settings form.
    merged.appearance = { ...merged.appearance };
    if (base.appearance.windowPosition) merged.appearance.windowPosition = base.appearance.windowPosition;
    else delete merged.appearance.windowPosition;

    const saved = credentials(this.settings);
    for (const [slot, config] of credentials(merged)) {
      const old = saved.get(slot);
      if (!sameAddress(old, config)) checkEndpoint(config);
      const keep = config.hasApiKey === true && sameAddress(old, config);
      const typed = typeof config.apiKey === 'string' ? config.apiKey : '';
      config.apiKey = typed || (keep ? old.apiKey : '');
      delete config.apiKeyEnc;
      delete config.apiKeyLocked;
      if (config.apiKey || keep) delete config.hasApiKey;
      else config.hasApiKey = false;
    }
    return merged;
  }

  getBridgeToken(): string {
    if (this.bridgeToken) return this.bridgeToken;
    try {
      const saved = readOptional(this.bridgeTokenPath)?.trim();
      if (saved && /^[a-f0-9]{32,128}$/i.test(saved)) {
        this.bridgeToken = saved;
        return saved;
      }
      const generated = randomBytes(32).toString('hex');
      fs.writeFileSync(this.bridgeTokenPath, generated, { encoding: 'utf-8', mode: 0o600 });
      this.bridgeToken = generated;
      return generated;
    } catch {
      // Do not announce a listener whose token the plugin cannot read.
      return '';
    }
  }

  withArchiveChange?: (restriction: boolean, save: (remove: () => void) => void) => void;
  withMemoryRetention?: (next: Required<Pick<LunaSettings, 'memoryPolicy'>> & LunaSettings, save: () => void) => void;

  saveSettings(patch: Partial<LunaSettings>): LunaSettings {
    const incoming = mergeSettings(this.settings, patch);
    incoming.engines = normalizeEngines(incoming.engines);
    const oldSlots = credentials(this.settings);
    if (!sameAddress(oldSlots.get('compat:' + incoming.engines.currentId), incoming.openaiCompat)
        && !patch.openaiCompat?.apiKey) incoming.openaiCompat = { ...incoming.openaiCompat, apiKey: '' };
    const nextSlots = credentials(incoming);
    const merged = stripTransientFields(incoming);
    merged.engines ??= normalizeEngines();
    const previous = normalizeEngines(this.settings.engines);
    merged.engines.revision = previous.revision;
    for (const p of merged.engines.profiles) {
      const old = previous.profiles.find(item => item.id === p.id);
      if (!old || !sameCompatTarget(old.config, p.config) || this.locked.has('compat:' + p.id)) p.allow = [];
    }
    // Returning to the provider default must restore the pre-picker chat profile.
    if (!merged.gemini.thinkingLevel) delete merged.gemini.thinkingLevel;

    normalizePosition(merged.appearance);

    // Clamp numeric appearance ranges defensively
    Object.assign(merged.appearance, normalizeScales(merged.appearance));
    Object.assign(merged.appearance, normalizeLifeIntervals(merged.appearance));
    Object.assign(merged.appearance, normalizeChatter(merged.appearance));
    merged.appearance.posture = normalizePosture(merged.appearance.posture);
    delete (merged.appearance as Record<string, unknown>).autoPosture;
    delete (merged.appearance as Record<string, unknown>).postureSeconds;
    merged.appearance.autoStretch = merged.appearance.autoStretch === true;
    merged.appearance.autoTea = merged.appearance.autoTea === true;
    if (patch.appearance && patch.appearance.asahiMode === undefined && typeof patch.appearance.asahiEnabled === 'boolean') {
      merged.appearance.asahiMode = patch.appearance.asahiEnabled ? 'smart' : 'off';
    }
    Object.assign(merged.appearance, normalizeAppearanceExtras(merged.appearance));
    merged.appearance.reactionEffects = merged.appearance.reactionEffects !== false;
    merged.appearance.sakuraPetals = merged.appearance.sakuraPetals === true;
    merged.appearance.softShimmer = merged.appearance.softShimmer === true;
    merged.appearance.effectsModeVersion = 2;
    merged.manor = normalizeManor(merged.manor);
    merged.guide = normalizeGuide(merged.guide);
    if (shouldPauseSharing(this.settings, merged)) merged.guide = { ...merged.guide, pauseShare: true };
    merged.furniture = normalizeFurniture(merged.furniture);
    merged.autoBackup = merged.autoBackup === true;
    merged.entertainment = normalizeEntertainment(merged.entertainment, merged.watchers);
    merged.companionship = normalizeCompanionship(merged.companionship, merged.appearance);
    merged.apiBudget = normalizeBudget(merged.apiBudget);
    normalizePrimaryPrices(this.settings, merged, patch);
    merged.remarks = normalizeRemarks(merged.remarks);
    migrateRoutes(merged);
    const current = merged.activeProvider === 'gemini-api' ? 'gemini'
      : merged.activeProvider === 'openai-compat' ? 'compat:' + merged.engines.currentId : undefined;
    const active = current && nextSlots.get(current);
    if (current && active && this.locked.has(current) && active.hasApiKey !== false &&
        !active.apiKey && sameAddress(oldSlots.get(current), active)) {
      throw new Error('当前密钥无法解密，请先更换或清除。');
    }
    merged.chatContext = normalizeChatContext(merged.chatContext);
    merged.memoryPolicy = normalizeMemoryPolicy(merged.memoryPolicy, false);
    if (!merged.remarks.shareWork && !merged.remarks.shareCodexSteps) merged.remarks.shareCodexContext = false;
    Object.assign(merged.watchers, desktopPreferences(merged.watchers, this.settings.watchers.privateApps));
    // Existing media summaries have no application identity. A change to
    // exclusions or title sources retires the old grants for these summaries.
    const scope = (s: LunaSettings) => JSON.stringify([s.watchers.privateApps, s.watchers.appQuietEnabled,
      s.watchers.quietApps, s.entertainment.games, s.entertainment.aimpEnabled, s.entertainment.biliEnabled,
      s.entertainment.metadata]);
    if (scope(merged) !== scope(this.settings)) {
      for (const key of ['music', 'video', 'game'] as const) merged.memoryPolicy[key].share = [];
    }
    for (const source of memorySources) {
      if (!memoryAccess(merged, source).perceive) merged.memoryPolicy[source].share = [];
    }
    // A pause preserves consent. Disabling a reader retires the associated
    // grants, including shared switches that could cover both tools.
    const old = this.settings;
    const codexOff = old.watchers.codexEnabled && !merged.watchers.codexEnabled;
    const agyOff = old.watchers.antigravityEnabled && !merged.watchers.antigravityEnabled;
    if (codexOff || agyOff || (old.remarks.readCodex && !merged.remarks.readCodex) ||
        (old.remarks.readAntigravity && !merged.remarks.readAntigravity)) {
      merged.chatContext.goal = merged.remarks.shareWork = merged.remarks.shareCodexContext = false;
    }
    if (codexOff || (old.remarks.readCodexSteps && !merged.remarks.readCodexSteps)) {
      merged.chatContext.progress = merged.remarks.shareCodexSteps = merged.remarks.shareCodexContext = false;
    }
    if ((old.entertainment.metadata && !merged.entertainment.metadata) ||
        (old.entertainment.video.enabled && !merged.entertainment.video.enabled) ||
        (old.entertainment.music.enabled && !merged.entertainment.music.enabled))
      merged.remarks.shareMedia = merged.chatContext.titles = false;
    if (old.entertainment.game.enabled && !merged.entertainment.game.enabled)
      merged.remarks.shareGame = merged.chatContext.titles = false;
    merged.autonomy = autonomyFor(merged, false);
    merged.journal = journalFor(merged);
    merged.watchers.breakReminderMinutes = Math.max(0, Math.round(Number(merged.watchers.breakReminderMinutes) || 0));

    // Stage every key with the file write. A failed write must not let a
    // later window-position save persist keys from an abandoned draft.
    const encrypted = new Map<string, string>();
    const locked = new Set<string>();
    for (const [slot, config] of credentials(merged)) {
      const old = oldSlots.get(slot);
      if (!sameAddress(old, config)) checkEndpoint(config);
      const cipher = this.rawEncrypted.get(slot);
      if (config.apiKey) {
        encrypted.set(slot, cipher && old?.apiKey === config.apiKey ? cipher : encryptKey(config.apiKey));
      } else if (cipher && this.locked.has(slot) && sameAddress(old, config) &&
                 nextSlots.get(slot)?.hasApiKey !== false) {
        encrypted.set(slot, cipher);
        locked.add(slot);
      }
    }
    // Public revision covers masked key changes as well. Stale forms cannot
    // reapply a grant to a different destination, even after switching back.
    const identity = (s: LunaSettings) => JSON.stringify([
      s.activeProvider, s.openaiCompat, s.gemini, s.agyCli, s.engines,
      restrictions(s), s.chatContext, s.memoryPolicy, s.journal, s.autonomy, s.remarks.online, s.remarks.shareWork, s.remarks.shareCodexSteps,
      s.remarks.shareCodexContext, s.remarks.shareMedia, s.remarks.shareGame,
    ]);
    if (identity(merged) !== identity(this.settings) || locked.size !== this.locked.size) {
      merged.engines.revision++;
    }

    let restriction = false, retention = false;
    for (const source of memorySources) {
      const before = memoryAccess(this.settings, source), after = memoryAccess(merged, source);
      restriction ||= (before.remember && !after.remember) || after.days < before.days;
      retention ||= after.days !== before.days;
    }
    const changeArchives = (restriction || (this.settings.autoBackup && !merged.autoBackup)) && this.withArchiveChange;
    const changeRetention = retention && this.withMemoryRetention;
    const disk = this.serializeForDisk(merged, encrypted);
    // Renderer patches are expanded before reaching the store. A full
    // remarks object is not evidence the user confirmed either retention period.
    const keepRecovery = this.protectOldRemarks && patch.remarkRetentionPending !== false;
    if (keepRecovery) disk.remarksRecovery = true;
    const next = { ...merged, memoryPolicy: merged.memoryPolicy };
    // The vault can restore removed copies and SQLite can still roll back
    // until this synchronous transaction returns. Never remove a recovery
    // point just because a draft was valid: first publish the settings.
    const save = (remove?: () => void) => {
      const previous = changeArchives || changeRetention ? readOptional(this.settingsPath) : undefined;
      let published = false;
      const write = () => {
        this.writeJsonAtomic(this.settingsPath, disk);
        published = true;
        remove?.();
      };
      try {
        if (changeRetention) changeRetention(next, write);
        else write();
      } catch (error) {
        if (published) {
          if (previous === undefined) fs.rmSync(this.settingsPath, { force: true });
          else this.writeTextAtomic(this.settingsPath, previous);
        }
        throw error;
      }
    };
    if (changeArchives) changeArchives(restriction, save);
    else save();
    this.hasSettingsFile = true;
    this.protectOldRemarks = keepRecovery;
    this.rawEncrypted = encrypted;
    this.locked = locked;
    if (!sameGenerationPolicy(this.settings, merged)) this.generationRevision++;
    this.settings = merged;
    return this.getSettings();
  }

  // A drag is not a settings save. The in-memory view can temporarily be
  // offline while a key is locked. Preserve the original on-disk settings.
  private persistPosition(key: 'windowPosition' | 'miniTimerPinned', next: Position): boolean {
    try {
      const text = readOptional(this.settingsPath);
      if (text === undefined && (this.hasSettingsFile || this.protectOldRemarks)) return false;
      const disk: StoredSettings = text === undefined ? this.serializeForDisk(this.settings) : JSON.parse(text);
      if (!disk || typeof disk !== 'object' || Array.isArray(disk)) return false;
      if (disk.appearance === undefined) disk.appearance = {} as StoredSettings['appearance'];
      if (!disk.appearance || typeof disk.appearance !== 'object' || Array.isArray(disk.appearance)) return false;
      // Never duplicate a legacy cleartext credential during a drag. An
      // explicit save can migrate it once system protection is available.
      if (disk.gemini?.apiKey || disk.openaiCompat?.apiKey || disk.engines?.profiles?.some(p => p?.config?.apiKey)) return false;
      if (key === 'miniTimerPinned') {
        const pinned = disk.appearance.miniTimerPinned;
        if (!pinned || !coordinates(pinned.x, pinned.y)) return false;
      }
      disk.appearance[key] = next;
      this.writeJsonAtomic(this.settingsPath, disk);
      this.hasSettingsFile = true;
      this.settings = { ...this.settings, appearance: { ...this.settings.appearance, [key]: next } };
      return true;
    } catch { return false; }
  }

  saveTimerPosition(pos: { x: number; y: number }): boolean {
    const prev = this.settings.appearance.miniTimerPinned;
    const next = pos && coordinates(pos.x, pos.y);
    if (!prev || !next) return false;
    if (prev.x === next.x && prev.y === next.y) return true;
    return this.persistPosition('miniTimerPinned', next);
  }

  saveWindowPosition(x: number, y: number, details?: { side: PanelSide; width: number; height: number }): boolean {
    const prev = this.settings.appearance.windowPosition;
    const next = windowPosition({ ...(details ?? prev), x, y });
    if (!next || (details && (!next.side || !next.width || !next.height))) return false;
    if (prev && prev.x === next.x && prev.y === next.y && prev.side === next.side &&
        prev.width === next.width && prev.height === next.height) return true;
    return this.persistPosition('windowPosition', next);
  }

  get threadId(): string {
    return this.thread.threadId;
  }

  getHistory(scope: 'local' | 'model' = 'local'): ChatSnapshot {
    // Old shared transcripts had no trustworthy target metadata. Keep them
    // visible locally, but never send them to an inferred destination.
    const target = scope === 'model' ? profileKey(this.settings) : undefined;
    const rows = target ? this.thread.messages.filter(m => m.profile === target) : this.thread.messages;
    return {
      threadId: this.threadId,
      messages: structuredClone(rows.map(({ profile: _private, ...message }) => message)),
      hasArchive: fs.existsSync(this.legacyPath),
    };
  }

  getLegacyHistory(): ChatMessage[] {
    if (!fs.existsSync(this.legacyPath)) return [];
    try {
      const old = JSON.parse(fs.readFileSync(this.legacyPath, 'utf-8'));
      return Array.isArray(old) ? old : [];
    } catch {
      return [];
    }
  }

  appendTurn(threadId: string, user: ChatMessage, reply: ChatMessage, agySessionId?: string): void {
    if (threadId !== this.threadId) throw new Error('对话已切换。');
    const profile = profileKey(this.settings);
    const messages = [...this.thread.messages, { ...user, profile }, { ...reply, profile }].slice(-MAX_HISTORY_ITEMS);
    let kept = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].imageDataUrl && ++kept > MAX_STORED_IMAGES) {
        messages[i] = { ...messages[i], imageDataUrl: undefined };
      }
    }
    this.saveThread({ threadId, messages, agySessionId });
  }

  clearHistory(threadId: string): ChatSnapshot {
    if (threadId !== this.threadId) throw new Error('对话已切换。');
    this.saveThread({ threadId: randomUUID(), messages: [] });
    return this.getHistory();
  }

  takeAgySessionId(): string | undefined {
    // A failed or interrupted CLI turn may already exist remotely. Resume again
    // only after a subsequent successful text-only turn writes its session ID.
    const sessionId = this.thread.messages.at(-1)?.profile === profileKey(this.settings) ? this.thread.agySessionId : undefined;
    if (sessionId) this.saveThread({ ...this.thread, agySessionId: undefined });
    return sessionId;
  }

  getSandboxDir(): string {
    const dir = path.join(this.dataDir, 'agy-sandbox');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private serializeForDisk(settings: LunaSettings, encrypted = this.rawEncrypted): StoredSettings {
    const payload = stripTransientFields(settings);
    for (const [slot, config] of credentials(payload)) {
      const cipher = encrypted.get(slot);
      if (cipher) config.apiKeyEnc = cipher;
      else if (config.apiKey) throw new Error('密钥尚未加密，未保存设置。');
      config.apiKey = '';
    }
    return payload;
  }

  private threadPath(settings: LunaSettings): string {
    return path.join(this.dataDir, 'chat-' + profileKey(settings) + '.json');
  }

  private saveThread(next: Thread): void {
    this.writeJsonAtomic(this.historyPath, next);
    this.thread = next;
  }

  private decryptSlot(slot: string, plain: string, enc?: string): string {
    if (typeof enc === 'string' && enc.trim()) {
      this.rawEncrypted.set(slot, enc.trim());
      if (canEncrypt()) {
        try {
          return safeStorage.decryptString(Buffer.from(enc.trim(), 'base64'));
        } catch { /* Preserve the ciphertext until explicit removal or replacement. */ }
      }
      this.locked.add(slot);
      return '';
    }
    if (plain && canEncrypt()) {
      try { this.rawEncrypted.set(slot, encryptKey(plain)); }
      catch { /* A future save must succeed at encryption before it can write. */ }
    }
    return plain;
  }

  private loadSettings(): LunaSettings {
    const text = readOptional(this.settingsPath);
    let raw: Partial<StoredSettings> = {};
    if (text !== undefined) {
      try {
        raw = JSON.parse(text);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SyntaxError('设置格式有误');
        this.protectOldRemarks = raw.remarksRecovery === true;
        delete raw.remarksRecovery;
        this.hasSettingsFile = true;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        backupCorruptFile(this.settingsPath);
        raw = {};
      }
    }
    return this.normalizeSettings(raw, this.hasSettingsFile);
  }

  private normalizeSettings(raw: Partial<StoredSettings>, exists: boolean): LunaSettings {
    const engines = normalizeEngines(raw.engines);
    let hasLegacyPlaintext = false;
    const restore = (slot: string, config: Secret, enc = config.apiKeyEnc) => {
      if (config.apiKey && !enc) hasLegacyPlaintext = true;
      return this.decryptSlot(slot, config.apiKey || '', enc);
    };
    for (const profile of engines.profiles) {
      const original: Secret | undefined = raw.engines?.profiles?.find(p => p?.id === profile.id)?.config;
      const slot = 'compat:' + profile.id;
      profile.config.apiKey = restore(slot, profile.config, original?.apiKeyEnc);
      if (this.locked.has(slot)) profile.allow = [];
    }
    // 1B -> 1B+ Way A effects migration:
    // Old 1B wrote sakuraPetals:true & softShimmer:true by default with no effectsModeVersion.
    // If a legacy file has at least one ambient flag explicitly set to false, preserve the user's
    // explicit choice and enable reactionEffects by default; otherwise migrate legacy defaults to
    // Way A defaults (reactionEffects:true, sakuraPetals:false, softShimmer:false).
    const isLegacyEffects = exists && (raw.appearance?.effectsModeVersion ?? 1) < 2 && raw.appearance?.reactionEffects === undefined;
    const legacyExplicitlyCustomized = isLegacyEffects && (raw.appearance?.sakuraPetals === false || raw.appearance?.softShimmer === false);
    const appearance = {
      ...DEFAULT_SETTINGS.appearance,
      ...raw.appearance,
      posture: normalizePosture(raw.appearance?.posture),
      autoStretch: raw.appearance?.autoStretch === true,
      autoTea: raw.appearance?.autoTea === true,
      ...normalizeLifeIntervals(raw.appearance),
      ...normalizeAppearanceExtras(raw.appearance ?? {}),
      reactionEffects: raw.appearance?.reactionEffects ?? DEFAULT_SETTINGS.appearance.reactionEffects,
      sakuraPetals: isLegacyEffects
        ? (legacyExplicitlyCustomized ? raw.appearance?.sakuraPetals === true : false)
        : (raw.appearance?.sakuraPetals ?? DEFAULT_SETTINGS.appearance.sakuraPetals),
      softShimmer: isLegacyEffects
        ? (legacyExplicitlyCustomized ? raw.appearance?.softShimmer === true : false)
        : (raw.appearance?.softShimmer ?? DEFAULT_SETTINGS.appearance.softShimmer),
      effectsModeVersion: 2,
    };
    delete (appearance as Record<string, unknown>).autoPosture;
    delete (appearance as Record<string, unknown>).postureSeconds;
    normalizePosition(appearance);
    // New installs or legacy default-scale profiles without an explicit fullScale
    // start full-body at the recommended 810 height; saved values are preserved.
    if (raw.appearance?.fullScale === undefined && (!exists || Math.abs((raw.appearance?.petScale ?? 1) - 1) < 1e-4)) {
      appearance.fullScale = 1.35;
    }
    const geminiRaw = { ...DEFAULT_SETTINGS.gemini, ...(raw.gemini ?? {}) };
    const openaiRaw = { ...DEFAULT_SETTINGS.openaiCompat, ...(raw.openaiCompat ?? {}) };
    const geminiKey = restore('gemini', geminiRaw);
    const openaiKey = restore('compat:' + engines.currentId, openaiRaw);
    const loaded = stripTransientFields({
      ...DEFAULT_SETTINGS,
      ...raw, engines, guide: normalizeGuide(raw.guide),
      furniture: normalizeFurniture(raw.furniture),
      autoBackup: raw.autoBackup === true,
      gemini: { ...geminiRaw, apiKey: geminiKey },
      agyCli: { ...DEFAULT_SETTINGS.agyCli, ...(raw.agyCli ?? {}) },
      openaiCompat: { ...openaiRaw, apiKey: openaiKey },
      persona: { ...DEFAULT_SETTINGS.persona, ...(raw.persona ?? {}) },
      appearance: { ...appearance, ...normalizeScales(appearance), ...normalizeChatter(appearance) },
      manor: normalizeManor(raw.manor),
      entertainment: normalizeEntertainment(raw.entertainment, raw.watchers),
      companionship: normalizeCompanionship(raw.companionship, appearance),
      remarks: normalizeRemarks(raw.remarks),
      chatContext: normalizeChatContext(raw.chatContext),
      apiBudget: normalizeBudget(raw.apiBudget),
      watchers: { ...DEFAULT_SETTINGS.watchers, ...raw.watchers, ...desktopPreferences(raw.watchers) },
    });
    const slot = loaded.activeProvider === 'gemini-api' ? 'gemini'
      : loaded.activeProvider === 'openai-compat' ? 'compat:' + engines.currentId : undefined;
    if (slot && this.locked.has(slot)) loaded.activeProvider = 'offline';
    migrateRoutes(loaded);
    const offline = loaded.activeProvider === 'offline';
    // A deliberate hold survives a restart, including while the user is
    // offline. All sharing and background calls stay gated by pauseShare.
    const held = loaded.guide?.pauseShare === true;
    loaded.memoryPolicy = normalizeMemoryPolicy(raw.memoryPolicy, !held && (offline || loaded.activeProvider === 'agy-cli'));
    loaded.autonomy = autonomyFor(loaded);
    loaded.journal = journalFor(loaded);
    if (offline && !held) {
      loaded.chatContext = normalizeChatContext();
      pauseRemarks(loaded);
    }
    if (hasLegacyPlaintext && !this.locked.size && canEncrypt()) {
      try {
        this.writeJsonAtomic(this.settingsPath, this.serializeForDisk(loaded));
      } catch {
        // Non-fatal; will migrate on next explicit save
      }
    }
    return exists ? loaded : firstRun(loaded);
  }

  private loadThread(file: string): Thread | undefined {
    const text = readOptional(file);
    if (text === undefined) return;
    try {
      const data = JSON.parse(text) as Thread;
      if (typeof data?.threadId !== 'string' || !data.threadId || !Array.isArray(data.messages))
        throw new SyntaxError('本地对话记录无法读取。');
      return { ...data, messages: data.messages.slice(-MAX_HISTORY_ITEMS) };
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      backupCorruptFile(file);
      return { threadId: randomUUID(), messages: [] };
    }
  }

  private writeJsonAtomic(targetPath: string, payload: unknown): void {
    this.writeTextAtomic(targetPath, JSON.stringify(payload, null, 2));
  }

  private writeTextAtomic(targetPath: string, body: string): void {
    const tempPath = `${targetPath}.${randomUUID()}.tmp`;
    let fd: number | undefined;
    try {
      if (typeof fs.openSync === 'function' && typeof fs.closeSync === 'function') {
        fd = fs.openSync(tempPath, 'w');
        fs.writeFileSync(fd, body, 'utf-8');
        if (typeof fs.fsyncSync === 'function') {
          try { fs.fsyncSync(fd); } catch { /* Best-effort fsync on virtual/network FS. */ }
        }
        fs.closeSync(fd);
        fd = undefined;
      } else {
        fs.writeFileSync(tempPath, body, 'utf-8');
      }

      const delays = [15, 30, 60, 100];
      for (let attempt = 0; ; attempt++) {
        try {
          fs.renameSync(tempPath, targetPath);
          return;
        } catch (error) {
          const code = (error as NodeJS.ErrnoException)?.code;
          const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
          if (!retryable || attempt >= delays.length) throw error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delays[attempt]);
        }
      }
    } finally {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* ignore */ }
      }
      if (typeof fs.rmSync === 'function') {
        try { fs.rmSync(tempPath, { force: true }); } catch { /* ignore */ }
      }
    }
  }
}
