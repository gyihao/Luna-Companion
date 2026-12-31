// SPDX-License-Identifier: MPL-2.0
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';

const signature = Buffer.from('LUNA-PET\x01', 'ascii');
export const maxArchive = 32 * 1024 * 1024;
const prefix = signature.length + 16 + 12;
function keyFor(password: string, salt: Buffer) {
  if (typeof password !== 'string' || password.trim().length < 10 || password.length > 256)
    throw Error('档案密码长度不合适');
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 * 1024 },
      (error, bytes) => error ? reject(error) : resolve(bytes));
  });
}

// Fixed cost and format. Never use a file-provided KDF or file-provided sizes.
export async function sealArchive(text: string, password: string) {
  if (Buffer.byteLength(text) > maxArchive - prefix - 16) throw Error('档案过大');
  const salt = randomBytes(16), iv = randomBytes(12);
  const header = Buffer.concat([signature, salt, iv]);
  const key = await keyFor(password, salt);
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(header);
    return Buffer.concat([header, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  } finally { key.fill(0); }
}

export async function unsealArchive(data: Buffer, password: string) {
  if (data.length > maxArchive || data.length <= prefix + 16 || !data.subarray(0, signature.length).equals(signature))
    throw Error('不支持的档案格式');
  const key = await keyFor(password, data.subarray(signature.length, prefix - 12));
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(prefix - 12, prefix), { authTagLength: 16 });
    cipher.setAAD(data.subarray(0, prefix));
    cipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([cipher.update(data.subarray(prefix, -16)), cipher.final()]).toString('utf8');
  } finally { key.fill(0); }
}
