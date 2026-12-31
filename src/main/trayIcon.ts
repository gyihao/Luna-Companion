// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { nativeImage, type NativeImage } from 'electron';

function resolveIconFile(filename: string): string | null {
  const built = path.join(__dirname, 'assets', filename);
  if (fs.existsSync(built)) return built;
  return null;
}

export function loadLunaAppIcon(): NativeImage | undefined {
  const file = resolveIconFile('luna.ico');
  if (!file) return undefined;
  const img = nativeImage.createFromPath(file);
  return img.isEmpty() ? undefined : img;
}

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp 32x32 RGBA PNG tray icon: midnight obsidian badge with silver crescent
 * and Luna's signature ruby-crimson highlight.
 */
export function createLunaTrayIcon(): NativeImage {
  const official = resolveIconFile('tray.ico');
  if (official) {
    const img = nativeImage.createFromPath(official);
    if (!img.isEmpty()) return img;
  }
  const size = 32;
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = 15.5;
  const cy = 15.5;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter type 0 (None)
    for (let x = 0; x < size; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (dist <= 14.2) {
        // Deep obsidian violet backdrop
        r = 22;
        g = 18;
        b = 30;
        a = dist > 13.2 ? Math.round((14.2 - dist) * 255) : 255;

        // Silver ring border
        if (dist >= 11.4 && dist <= 13.4) {
          r = 222;
          g = 216;
          b = 236;
        }

        // Crescent moon (silver-lavender)
        const dMoonOuter = Math.hypot(x - 14.5, y - 15.5);
        const dMoonCut = Math.hypot(x - 18.2, y - 13.8);
        if (dMoonOuter <= 8.2 && dMoonCut >= 6.8) {
          r = 240;
          g = 236;
          b = 248;
        }

        // Ruby gem accent (Luna's eye crimson)
        const dGem = Math.hypot(x - 20.5, y - 19.5);
        if (dGem <= 3.3) {
          r = 216;
          g = 52;
          b = 88;
        }
        if (dGem <= 1.2) {
          r = 255;
          g = 178;
          b = 198;
        }
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(png);
}
