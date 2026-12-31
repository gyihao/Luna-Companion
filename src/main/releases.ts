// SPDX-License-Identifier: MPL-2.0
import type { ProjectPage, UpdateResult } from '../shared/release';
import { version as productVersion } from '../../package.json';

import { publicRepository, validPublicRepository } from '../shared/public-repository.mjs';
export { publicRepository };
const pages = { home: '', releases: '/releases', feedback: '/issues', help: '/blob/main/HELP.md',
  privacy: '/blob/main/PRIVACY.md', credits: '/blob/main/CREDITS.md', source: '/tree/v' + productVersion };
export function projectPage(page: ProjectPage, repo = publicRepository) {
  if (!validPublicRepository(repo) || typeof page !== 'string' || !Object.hasOwn(pages,page)) return;
  return 'https://github.com/' + repo + pages[page];
}

function versionParts(tag: string) {
  if (typeof tag !== 'string') return null;
  const v = /^v?(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})(?:-(beta|rc)\.(0|[1-9]\d{0,7}))?$/.exec(tag);
  return v && [+v[1], +v[2], +v[3], v[4] === 'beta' ? 0 : v[4] === 'rc' ? 1 : 2, +(v[5] ?? 0)];
}

function newer(a: number[], b: number[]) {
  const i = a.findIndex((part,idx) => part !== b[idx]);
  return i >= 0 && a[i] > b[i];
}

export function chooseRelease(current: string, data: unknown): UpdateResult {
  const installed = versionParts(current);
  if (!installed || !Array.isArray(data)) return { state:'unavailable' };
  let best = installed, found = '', valid = false;
  for (const row of data) {
    if (!row || row.draft !== false || typeof row.tag_name !== 'string' || typeof row.prerelease !== 'boolean') continue;
    const parts = versionParts(row.tag_name);
    if (!parts || (installed[3] === 2 && (row.prerelease || parts[3] !== 2))) continue;
    valid = true;
    if (newer(parts,best)) { best = parts; found = row.tag_name.replace(/^v/,''); }
  }
  return found ? { state:'new', version:found } : { state: valid ? 'current' : 'unavailable' };
}

export async function checkRelease(current: string, repo = publicRepository, request = fetch): Promise<UpdateResult> {
  if (!validPublicRepository(repo)) return { state:'unconfigured' };
  if (!versionParts(current)) return { state:'unavailable' };
  try {
    const response = await request('https://api.github.com/repos/' + repo + '/releases?per_page=100', {
      headers: {Accept:'application/vnd.github+json', 'User-Agent':'Luna-Companion'},
      credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(9000),
    });
    // A partial list or a redirect must not be presented as proof of currency.
    if (response.status !== 200 || response.redirected || !response.body) {
      await response.body?.cancel();
      return { state:'unavailable' };
    }
    const reader = response.body.getReader();
    const blocks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if ((bytes += value.length) > 4 * 1024 * 1024) {
        await reader.cancel();
        return { state:'unavailable' };
      }
      blocks.push(value);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(blocks));
    return chooseRelease(current, JSON.parse(text));
  } catch { return { state:'unavailable' }; }
}
