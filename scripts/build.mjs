// SPDX-License-Identifier: MPL-2.0
import { build } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildElectron } from './build-electron.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
if (resolve(process.cwd()) !== resolve(root)) throw Error('请从项目根目录构建');
await build({ root, envFile: false });
await buildElectron(resolve(root, 'dist'));
