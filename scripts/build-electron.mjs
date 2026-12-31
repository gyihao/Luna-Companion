// SPDX-License-Identifier: MPL-2.0
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHelpers } from './build-desktop-sense.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export async function buildElectron(output) {
  const sharedConfig = {
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    sourcemap: false,
    metafile: true,
    // debug and ws catch absence of these optional helpers. Pin that fallback
    // instead of probing the host's node_modules for native code at launch.
    plugins: [{
      name: 'bundled-optional-fallbacks',
      setup(builder) {
        builder.onResolve({ filter: /^(supports-color|bufferutil|utf-8-validate)$/ }, args => {
          if (!/\/node_modules\/(debug|ws)\//.test(args.importer.replaceAll('\\', '/'))) return;
          return { path: args.path, namespace: 'optional-fallback' };
        });
        builder.onLoad({ filter: /.*/, namespace: 'optional-fallback' }, () => ({
          contents: 'module.exports = undefined; throw Error("Optional native helper omitted")',
        }));
      },
    }],
    external: ['electron'],
    logLevel: 'info',
  };

  const helperDir = await buildHelpers(path.join(output, 'main'));
  mkdirSync(path.join(output, 'main/assets'), { recursive: true });
  for (const [src, dest] of [['app.ico', 'luna.ico'], ['tray.ico', 'tray.ico']]) {
    copyFileSync(path.join(rootDir, 'example', src), path.join(output, 'main/assets', dest));
  }
  const bundles = await Promise.all([
    build({
      ...sharedConfig,
      define: { __LUNA_HELPER_DIR__: JSON.stringify(helperDir) },
      entryPoints: [path.join(rootDir, 'src/main/index.ts')],
      outfile: path.join(output, 'main/index.cjs'),
    }),
    build({
      ...sharedConfig,
      entryPoints: [path.join(rootDir, 'src/preload/index.ts')],
      outfile: path.join(output, 'preload/index.cjs'),
    }),
  ]);
  return bundles.map(result => result.metafile);
}
