// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import { ALL_SPRITE_SLOTS, type SpriteManifest, type SpriteSlot } from '../shared/types';

// Old portable copies may contain optional PNGs. Never create that tree or
// follow redirects through a linked parent, junction, file or hard link.
export function spriteDirectory(root: string) {
  let current = root;
  try {
    for (const part of ['assets', 'luna', 'default']) {
      current = path.join(current, part);
      if (!fs.lstatSync(current, { throwIfNoEntry: false })?.isDirectory()) return;
    }
    return current;
  } catch { return; }
}

function spriteFile(dir: string | undefined, slot: SpriteSlot) {
  if (!dir) return;
  const file = path.join(dir, slot + '.png');
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat?.isFile() && stat.nlink === 1 && stat.size >= 24 && stat.size <= 32 * 1024 * 1024)
      return { file, stat };
  } catch { /* Unreadable legacy art falls back locally. */ }
}

export function spriteManifest(root: string): SpriteManifest {
  const dir = spriteDirectory(root);
  const manifest = {} as SpriteManifest;
  for (const slot of ALL_SPRITE_SLOTS) {
    const item = spriteFile(dir, slot);
    const updatedAt = item && Math.floor(item.stat.mtimeMs);
    manifest[slot] = item ? { slot, exists: true, updatedAt,
      url: 'luna-asset://default/' + slot + '.png?v=' + updatedAt } : { slot, exists: false };
  }
  return manifest;
}

export async function spriteResponse(root: string, request: Pick<Request, 'url' | 'method'>) {
  const missing = () => new Response('Not Found', { status: 404 });
  try {
    if (request.method !== 'GET') return missing();
    const slot = ALL_SPRITE_SLOTS.find(key => {
      const base = 'luna-asset://default/' + key + '.png';
      return request.url === base || (request.url.startsWith(base) && /^\?v=\d{1,16}$/.test(request.url.slice(base.length)));
    });
    if (!slot) return missing();
    const item = spriteFile(spriteDirectory(root), slot);
    if (!item) return missing();
    const handle = await fs.promises.open(item.file, 'r');
    try {
      const stat = await handle.stat();
      if (stat.ino !== item.stat.ino || stat.dev !== item.stat.dev || stat.size !== item.stat.size ||
          stat.nlink !== 1 || !stat.isFile()) return missing();
      const bytes = new Uint8Array(stat.size);
      for (let offset = 0; offset < bytes.length;) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) return missing();
        offset += bytesRead;
      }
      const png = new DataView(bytes.buffer);
      const width = png.getUint32(16), height = png.getUint32(20);
      if (png.getUint32(0) !== 0x89504e47 || png.getUint32(4) !== 0x0d0a1a0a ||
          png.getUint32(8) !== 13 || png.getUint32(12) !== 0x49484452 ||
          !width || !height || width * height > 32_000_000) return missing();
      // file: pages have an opaque origin. Allow an anonymous read of this
      // already verified local sprite so the renderer can sample alpha.
      return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': 'null' } });
    } finally { await handle.close(); }
  } catch { return missing(); }
}
