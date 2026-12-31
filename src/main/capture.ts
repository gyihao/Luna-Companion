// SPDX-License-Identifier: MPL-2.0
import { clipboard, desktopCapturer, screen, nativeImage } from 'electron';

export async function capturePrimaryScreen(): Promise<string | null> {
  const primary = screen.getPrimaryDisplay();
  const { width, height } = primary.size;
  const maxWidth = 1600;
  const scale = width > maxWidth ? maxWidth / width : 1;

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.max(640, Math.round(width * scale)),
      height: Math.max(360, Math.round(height * scale)),
    },
  });

  if (sources.length === 0) return null;

  const matched =
    sources.find((s) => s.display_id === String(primary.id)) ?? sources[0];

  if (!matched || matched.thumbnail.isEmpty()) return null;
  const jpeg = matched.thumbnail.toJPEG(84);
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

export async function readClipboardImage(): Promise<string | null> {
  const item = (await clipboard.read()).find(entry => entry.types.includes('image/png'));
  if (!item) return null;
  const blob = await item.getType('image/png');
  if (blob.size > 32 * 1024 * 1024) return null;
  const img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
  if (img.isEmpty()) return null;

  const { width } = img.getSize();
  const resized = width > 1600 ? img.resize({ width: 1600 }) : img;
  const pngBuffer = resized.toPNG();
  if (pngBuffer.byteLength > 1_200_000) {
    const jpegBuffer = resized.toJPEG(85);
    return `data:image/jpeg;base64,${jpegBuffer.toString('base64')}`;
  }
  return `data:image/png;base64,${pngBuffer.toString('base64')}`;
}
