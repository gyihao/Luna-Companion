// SPDX-License-Identifier: MPL-2.0
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// No layered portrait registry is required. Missing layers select the SVG actor.
// These metadata entries give settings, the ledger and chat their own small icon.
const icons = ['asahi-ui-full', 'asahi-ui-bust', 'asahi-ledger-normal', 'asahi-ledger-happy',
  'asahi-ledger-tense', 'asahi-ledger-puzzled', 'manor-idle', 'manor-music'];

export default defineConfig({
  base: './',
  publicDir: false,
  server: { fs: { allow: [__dirname] } },
  css: { postcss: { plugins: [] } },
  resolve: { alias: { '@shared': path.resolve(__dirname, 'src/shared') } },
  plugins: [react(), {
    name: 'example-companion',
    apply: 'build',
    buildStart() {
      this.emitFile({ type: 'asset', fileName: 'assets/companion.svg',
        source: readFileSync(path.join(__dirname, 'src/renderer/styles/companion.svg')) });
    },
    transformIndexHtml() {
      return icons.map(name => ({ tag: 'meta', attrs: { name, content: './assets/companion.svg' } }));
    },
  }],
  build: { outDir: 'dist/renderer', emptyOutDir: true, sourcemap: false },
});
