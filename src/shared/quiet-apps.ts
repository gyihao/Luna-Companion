// SPDX-License-Identifier: MPL-2.0
import type { QuietAppRule } from './types';

export const quietAppLimit = 64;
const filenameLimit = 255;
const reserved = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9¹²³]) *\./i;
const forbidden = /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/u;

// The helper receives basenames only. Never turn a path, wildcard, or a
// truncated filename into a broader match than the user entered.
function executableName(value: unknown): string | undefined {
  if (typeof value !== 'string' || forbidden.test(value)) return;
  const name = value.trim();
  if (name.length > filenameLimit || !/\.exe$/i.test(name) ||
      !/[^.\s]/.test(name.slice(0, -4)) || reserved.test(name)) return;
  return name;
}

export function normalizeQuietApps(value: unknown): QuietAppRule[] {
  const rules: QuietAppRule[] = [];
  if (!Array.isArray(value)) return rules;
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || (item.mode !== 'quiet' && item.mode !== 'hide')) continue;
    const exe = executableName(item.exe);
    if (!exe || seen.has(exe.toUpperCase())) continue;
    seen.add(exe.toUpperCase());
    rules.push({ exe, mode: item.mode });
    if (rules.length === quietAppLimit) break;
  }
  return rules;
}

// A missing legacy preference is safe. Never silently drop a malformed
// exclusion or truncate a long list, which would broaden title access.
export function normalizePrivateApps(value: unknown): string[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > quietAppLimit) return;
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const exe = executableName(item);
    if (!exe || seen.has(exe.toUpperCase())) return;
    seen.add(exe.toUpperCase());
    names.push(exe);
  }
  return names;
}

export function pendingPrivateApp(names: readonly string[], input: string): { exe?: string; error?: string } {
  if (!input.trim()) return {};
  if (names.length >= quietAppLimit) return { error: `排除名单最多容纳 ${quietAppLimit} 个应用。` };
  const exe = executableName(input);
  if (!exe) return { error: '请填写完整的 .exe 文件名，不含路径或通配符。' };
  if (names.some(name => name.toUpperCase() === exe.toUpperCase())) return { error: '此应用已在隐私排除名单中。' };
  return { exe };
}

// Adding a row and saving the whole dialog must make the same decision.
export function pendingQuietApp(rules: readonly QuietAppRule[], input: QuietAppRule):
  { rule?: QuietAppRule; error?: string } {
  if (!input.exe.trim()) return {};
  if (rules.length >= quietAppLimit) return { error: `名单最多容纳 ${quietAppLimit} 个应用。` };
  const exe = executableName(input.exe);
  if (!exe) return { error: '请填写完整的 .exe 文件名，不含路径或通配符。' };
  if (rules.some(rule => rule.exe.toUpperCase() === exe.toUpperCase())) {
    return { error: '已在名单中，可直接调整原有规则。' };
  }
  return { rule: { exe, mode: input.mode } };
}
