// SPDX-License-Identifier: MPL-2.0
import { DEFAULT_SETTINGS, type LunaSettings } from './types';
import { normalizeRoutes, type Routes } from './remark-routing';
import { normalizeBudget, type ApiBudget } from './api-budget';
import { compatibleEndpoint } from './endpoint';

export const purposes = ['chat', 'remarks', 'diary', 'memory'] as const;
export type EnginePurpose = typeof purposes[number];
export type CompatConfig = LunaSettings['openaiCompat'];
type Prices = Pick<ApiBudget, 'inputPrice' | 'outputPrice'>;
type SavedPrices = { compat?: Prices; gemini?: Prices };
export type CompatProfile = {
  id: string;
  config: CompatConfig;
  allow: EnginePurpose[];
  inputPrice: number;
  outputPrice: number;
};

// The selected compatible endpoint stays in openaiCompat. Keeping its ID and
// prices outside the connection object preserves pre-upgrade chat filenames.
export type EngineSettings = {
  version: 1;
  revision: number;
  currentId: string;
  profiles: CompatProfile[];
  // Prices of inactive APIs only. The active pair remains in apiBudget,
  // so older settings and the meter don't need a second source of truth.
  primaryPrices?: SavedPrices;
  legacy?: Routes;
};

function prices(value?: Partial<Prices>): Prices {
  const { inputPrice, outputPrice } = normalizeBudget(value);
  return { inputPrice, outputPrice };
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9-]{1,64}$/i.test(id);
}

export function normalizeEngines(raw?: EngineSettings): EngineSettings {
  const source = raw?.version === 1 ? raw : undefined;
  const currentId = validId(source?.currentId) ? source.currentId : 'primary';
  const ids = new Set([currentId]);
  const profiles: CompatProfile[] = [];
  for (const item of Array.isArray(source?.profiles) ? source.profiles : []) {
    if (!validId(item?.id) || ids.has(item.id) || !item.config) continue;
    ids.add(item.id);
    const { model, baseUrl, preset, apiKey, hasApiKey, apiKeyLocked } = item.config;
    if (typeof model !== 'string' || typeof baseUrl !== 'string') continue;
    const { inputPrice, outputPrice } = normalizeBudget(item);
    profiles.push({
      id: item.id, inputPrice, outputPrice,
      config: {
        preset: ['deepseek', 'openai', 'ollama', 'lmstudio'].includes(preset) ? preset : 'custom',
        baseUrl, model, apiKey: typeof apiKey === 'string' ? apiKey : '',
        ...(typeof hasApiKey === 'boolean' && { hasApiKey }),
        ...(apiKeyLocked === true && { apiKeyLocked: true }),
      },
      allow: purposes.filter(p => Array.isArray(item.allow) && item.allow.includes(p)),
    });
  }
  const legacy = normalizeRoutes(source?.legacy);
  const revision = source?.revision;
  const primaryPrices: SavedPrices = {};
  for (const key of ['compat', 'gemini'] as const) {
    const saved = source?.primaryPrices?.[key];
    if (saved && typeof saved === 'object') primaryPrices[key] = prices(saved);
  }
  return {
    version: 1, currentId, profiles,
    revision: revision && Number.isSafeInteger(revision) && revision > 0 ? revision : 0,
    ...(Object.keys(primaryPrices).length && { primaryPrices }),
    ...(Object.keys(legacy).length && { legacy }),
  };
}

// Apply a provider or slot change to a fresh merged object. The main
// process does this before filling omitted draft fields with saved values.
// Never infer the price of one API from another, even via offline mode.
export function normalizePrimaryPrices(before: LunaSettings, next: LunaSettings, patch: Partial<LunaSettings>) {
  const previous = normalizeEngines(before.engines), engines = normalizeEngines(next.engines);
  const swapped = previous.currentId !== engines.currentId;
  const newAddress = before.openaiCompat.baseUrl !== next.openaiCompat.baseUrl;
  if (before.activeProvider === next.activeProvider && !swapped && !newAddress) return;
  const saved = { ...engines.primaryPrices };
  if (before.activeProvider === 'gemini-api') saved.gemini ??= prices(before.apiBudget);
  if (before.activeProvider === 'openai-compat' && !swapped && !newAddress)
    saved.compat ??= prices(before.apiBudget);
  const selected = swapped ? previous.profiles.find(p => p.id === engines.currentId)
    : newAddress ? undefined : saved.compat;
  const target = next.activeProvider === 'gemini-api' ? saved.gemini
    : next.activeProvider === 'openai-compat' ? selected : undefined;
  if (next.activeProvider === 'gemini-api') delete saved.gemini;
  if (next.activeProvider === 'openai-compat' || swapped || newAddress) delete saved.compat;
  if (Object.keys(saved).length) engines.primaryPrices = saved;
  else delete engines.primaryPrices;
  next.engines = engines;
  next.apiBudget = { ...next.apiBudget, ...prices({
    inputPrice: patch.apiBudget?.inputPrice ?? target?.inputPrice,
    outputPrice: patch.apiBudget?.outputPrice ?? target?.outputPrice,
  }) };
}

export function selectProvider(settings: LunaSettings, activeProvider: LunaSettings['activeProvider'],
                               openaiCompat = settings.openaiCompat) {
  const next = { ...settings, activeProvider, openaiCompat };
  normalizePrimaryPrices(settings, next, { activeProvider, openaiCompat });
  return next;
}

export function sameCompatTarget(a: CompatConfig, b: CompatConfig) {
  return a.preset === b.preset && a.baseUrl === b.baseUrl && a.model === b.model && a.apiKey === b.apiKey;
}

// A catalog response can fill a placeholder only. Apply it to the live
// slot, without replaying the request's snapshot of prices or permissions.
export function suggestModel(live: LunaSettings, queried: LunaSettings, model: string, profileId?: string) {
  if (live.activeProvider !== queried.activeProvider || live.engines?.revision !== queried.engines?.revision ||
      live.engines?.currentId !== queried.engines?.currentId) return live;
  const unchanged = (a: CompatConfig, b: CompatConfig) =>
    (!a.model.trim() || a.model.trim() === 'local-model') && sameCompatTarget(a, b) &&
    !!a.hasApiKey === !!b.hasApiKey && !!a.apiKeyLocked === !!b.apiKeyLocked;
  if (!profileId) {
    if (live.activeProvider !== 'openai-compat' || !unchanged(live.openaiCompat, queried.openaiCompat)) return live;
    return { ...live, openaiCompat: { ...live.openaiCompat, model } };
  }
  const engines = live.engines;
  const slot = engines?.profiles.find(p => p.id === profileId);
  const original = queried.engines?.profiles.find(p => p.id === profileId);
  if (!engines || !slot || !original || slot.allow.length || original.allow.length ||
      !unchanged(slot.config, original.config)) return live;
  const profiles = engines.profiles.map(p => p === slot ? { ...p, config: { ...p.config, model } } : p);
  return { ...live, engines: { ...engines, profiles } };
}

export function usableEndpoint({ baseUrl, model, apiKey, hasApiKey, apiKeyLocked }: CompatConfig) {
  if (!model.trim() || apiKeyLocked || !/^https?:\/\//i.test(baseUrl.trim())) return false;
  try {
    const { local } = compatibleEndpoint(baseUrl);
    return !!apiKey.trim() || !!hasApiKey || local;
  } catch { return false; }
}

// Switch by stable slot ID. Never reassign an address or key by list position.
export function selectProfile(settings: LunaSettings, id: string): LunaSettings {
  const compat = selectProvider(settings, 'openai-compat');
  const engines = normalizeEngines(compat.engines);
  const index = engines.profiles.findIndex(item => item.id === id);
  const selected = engines.profiles[index];
  if (!selected) return settings;
  const { inputPrice, outputPrice } = compat.apiBudget;
  engines.profiles[index] = {
    id: engines.currentId, config: settings.openaiCompat, allow: [], inputPrice, outputPrice,
  };
  engines.currentId = id;
  return {
    ...compat, engines, openaiCompat: selected.config,
    apiBudget: { ...settings.apiBudget, inputPrice: selected.inputPrice, outputPrice: selected.outputPrice },
  };
}

export function fallbackTargets(settings: LunaSettings, purpose: EnginePurpose): LunaSettings[] {
  if (settings.activeProvider !== 'openai-compat' && settings.activeProvider !== 'gemini-api') return [];
  const seen = new Set<string>();
  const destination = (c: CompatConfig) => JSON.stringify([c.baseUrl.trim().replace(/\/+$/, ''), c.model.trim(), c.apiKey]);
  if (settings.activeProvider === 'openai-compat') seen.add(destination(settings.openaiCompat));
  const choices: LunaSettings[] = [];
  for (const { config, allow, inputPrice, outputPrice } of normalizeEngines(settings.engines).profiles) {
    if (!allow.includes(purpose) || !usableEndpoint(config)) continue;
    const key = destination(config);
    if (seen.has(key)) continue;
    seen.add(key);
    // Only the budget follows the user to another provider. Even a future
    // adapter reading this snapshot cannot pick up the primary's grants.
    choices.push({
      ...DEFAULT_SETTINGS, activeProvider: 'openai-compat', openaiCompat: config,
      apiBudget: { ...settings.apiBudget, inputPrice, outputPrice },
    });
  }
  return choices;
}
