// SPDX-License-Identifier: MPL-2.0
import type { LunaSettings, ProviderKind } from './types';
import { geminiThinkingLevels } from './gemini-thinking';
import type { RemarkScene } from './remarks';

export type Channel = 'daily' | 'work' | 'media';
export type Route = {
  provider: 'follow' | Exclude<ProviderKind, 'offline'>;
  model: string;
  prices?: { inputPrice: number; outputPrice: number };
};
export type Routes = Partial<Record<Channel, Route>>;
export const channels: Channel[] = ['daily', 'work', 'media'];

export function normalizeRoutes(raw?: Routes): Routes {
  const routes: Routes = {};
  for (const channel of channels) {
    const route = raw?.[channel];
    if (!route || !['follow', 'openai-compat', 'gemini-api', 'agy-cli'].includes(route.provider)) continue;
    const price = (n: number) => Number.isFinite(n) && n >= 0 ? Math.min(n, 1e12) : 0;
    const model = route.provider !== 'follow' && typeof route.model === 'string'
      && /^[^\p{C}]{1,160}$/u.test(route.model.trim()) ? route.model.trim() : '';
    const { prices } = route;
    routes[channel] = { provider: route.provider, model, ...(prices && {
      prices: { inputPrice: price(prices.inputPrice), outputPrice: price(prices.outputPrice) },
    }) };
  }
  return routes;
}

type Scene = RemarkScene | 'manual';
export function channelFor(scene: Scene): Channel {
  return scene === 'work' ? 'work' : ['music', 'game', 'video'].includes(scene) ? 'media' : 'daily';
}

// Keep the store, chat identity and API keys untouched. The caller passes the
// resulting snapshot to both the authorization checks and the actual provider.
export function routeRemarks(settings: LunaSettings, scene: Scene): LunaSettings {
  if (settings.activeProvider === 'offline') return settings;
  const next = { ...settings };
  if (settings.activeProvider === 'gemini-api' && settings.gemini)
    next.gemini = { ...settings.gemini, thinkingLevel: geminiThinkingLevels(settings.gemini.model || '')[0] };
  if (settings.apiBudget) next.apiBudget = { ...settings.apiBudget, channel: channelFor(scene) };
  return next;
}

// Only for identifying legacy destinations during migration.
export function legacyRouteRemarks(settings: LunaSettings, scene: Scene): LunaSettings {
  const channel = channelFor(scene);
  const routes = settings.remarks.routes;
  const choice = routes?.[channel];
  const activeProvider = settings.activeProvider === 'offline' || !choice || choice.provider === 'follow'
    ? settings.activeProvider : choice.provider;
  if (activeProvider === 'offline') return settings;
  const next = { ...settings, activeProvider };
  const model = choice?.model;
  if (activeProvider === 'gemini-api' && settings.gemini) {
    const id = model || settings.gemini.model;
    next.gemini = { ...settings.gemini, model: id, thinkingLevel: geminiThinkingLevels(id || '')[0] };
  } else if (activeProvider === 'openai-compat' && model) {
    next.openaiCompat = { ...settings.openaiCompat, model };
  } else if (activeProvider === 'agy-cli' && model) {
    next.agyCli = { ...settings.agyCli, model };
  }
  if (settings.apiBudget) next.apiBudget = { ...settings.apiBudget, ...choice?.prices, channel };
  return next;
}
