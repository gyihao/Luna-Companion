// SPDX-License-Identifier: MPL-2.0
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = join(root, 'tools/desktop-sense')
const runtime = join(root, '.local-build/desktop-sense')
const desktop = ['Protocol.cs', 'Context.cs', 'Windows.cs', 'GameChoices.cs', 'WindowsGames.cs']
const media = ['MediaProtocol.cs', 'MediaWindows.cs', 'Aimp.cs']
export const helperSources = Object.freeze([...desktop, ...media].map(name => 'tools/desktop-sense/' + name))

// The running pet may still hold either executable open. Pin each main
// bundle to its own helper revision without replacing the running files.
function digest(files) {
  const hash = createHash('sha256')
  for (const file of files) hash.update(readFileSync(file)).update('\0')
  return hash.digest('hex')
}

export function helperRevision(base = root) {
  return 'sense-' + digest([join(base, 'scripts/build-desktop-sense.mjs'),
    ...[...desktop, ...media].map(name => join(base, 'tools/desktop-sense', name))]).slice(0, 16)
}

export function helperDigest(folder) {
  return digest(['desktop-sense.exe', 'media-sense.exe'].map(name => join(folder, name)))
}

export function helpersReady(folder) {
  try {
    return readFileSync(join(folder, 'complete.sha256'), 'utf8') === helperDigest(folder)
  } catch { return false }
}

export async function buildHelpers(outputDir) {
  if (process.platform !== 'win32') return ''
  const revision = helperRevision()
  const folder = join(outputDir, revision)
  if (!helpersReady(folder)) {
    await Promise.all([
      compile(folder, 'desktop-sense.exe', ...desktop),
      compile(folder, 'media-sense.exe', ...media),
    ])
    await writeFile(join(folder, 'complete.sha256'), helperDigest(folder))
  }
  return revision
}

async function compile(outputDir, filename, ...files) {
  if (process.platform !== 'win32') return null
  const folder = resolve(outputDir)
  const path = relative(root, folder)
  if (!path || path === '..' || path.startsWith('..' + sep) || isAbsolute(path)) {
    throw Error('桌面感知助手仅允许输出到项目子目录')
  }
  const temp = join(runtime, 'temp')
  await Promise.all([folder, temp].map(dir => mkdir(dir, { recursive: true })))
  const output = join(folder, filename)
  // AnyCPU runs as a native 64-bit process on 64-bit Windows, even when
  // the build itself uses the 32-bit .NET Framework compiler.
  const csc = join(process.env.SystemRoot, 'Microsoft.NET/Framework/v4.0.30319/csc.exe')
  await promisify(execFile)(csc, [
    '/nologo', '/noconfig', '/target:exe', '/platform:anycpu', '/optimize+', '/codepage:65001',
    '/reference:System.dll,System.Core.dll,System.Runtime.Serialization.dll,System.Xml.dll',
    '/out:' + output, ...files.map(file => join(source, file)),
  ], {
    cwd: root, windowsHide: true, timeout: 30_000,
    env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
  })
  return output
}

// Separate entry, linked without Windows.cs. No argument can turn this
// fixture into the live sensor, or the production helper into a test fixture.
export function buildDesktopSenseFixture() {
  return compile(runtime, 'synthetic.exe', 'Protocol.cs', 'Context.cs', 'Synthetic.cs')
}

export function buildMediaSenseFixture() {
  return compile(runtime, 'media-synthetic.exe', 'MediaProtocol.cs', 'MediaSynthetic.cs')
}

export function buildGameChoicesFixture() {
  return compile(runtime, 'games-synthetic.exe', 'Protocol.cs', 'Context.cs', 'GameChoices.cs', 'GamesSynthetic.cs')
}
