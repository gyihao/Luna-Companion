// SPDX-License-Identifier: MPL-2.0
export interface AsahiUiAssets {
  full?: string;
  bust?: string;
}

export interface AsahiLedgerAssets {
  normal?: string;
  happy?: string;
  tense?: string;
  puzzled?: string;
}

function resolveMetaUrl(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  const raw = meta?.content?.trim();
  if (!raw) return undefined;
  try {
    return new URL(raw, document.baseURI).href;
  } catch {
    return undefined;
  }
}

export function getAsahiUiAssets(): AsahiUiAssets {
  return {
    full: resolveMetaUrl('asahi-ui-full'),
    bust: resolveMetaUrl('asahi-ui-bust'),
  };
}

export function getAsahiLedgerAssets(): AsahiLedgerAssets {
  return {
    normal: resolveMetaUrl('asahi-ledger-normal'),
    happy: resolveMetaUrl('asahi-ledger-happy'),
    tense: resolveMetaUrl('asahi-ledger-tense'),
    puzzled: resolveMetaUrl('asahi-ledger-puzzled'),
  };
}
