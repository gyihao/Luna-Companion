// SPDX-License-Identifier: MPL-2.0
import { spawn } from 'node:child_process';
import path from 'node:path';

declare const __LUNA_HELPER_DIR__: string;

export function windowsProbe(file: 'desktop-sense.exe' | 'media-sense.exe') {
  if (process.platform !== 'win32') return;
  const folder = typeof __LUNA_HELPER_DIR__ === 'string' ? __LUNA_HELPER_DIR__ : '';
  return () => spawn(path.join(__dirname, folder, file), [], {
    cwd: __dirname, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    env: { SystemRoot: process.env.SystemRoot },
  });
}

type Launch = NonNullable<ReturnType<typeof windowsProbe>>;
type Session<T> = {
  open: Launch;
  fields?: () => object;
  decode: (line: string, id: number) => T | undefined;
  sample: (value: T, replies: number) => number;
  failed: () => void;
};

const retryDelays = [5_000, 30_000, 300_000];

// Each detector owns a separate process, timeout, sequence and retry budget.
// Only one request can be outstanding. A retired child cannot feed a new plan.
export class NativeProbe<T> {
  private child?: ReturnType<Launch>;
  private timer?: NodeJS.Timeout;
  private sequence = 0;
  private failures = 0;
  private session?: Session<T>;

  start(session: Session<T>) {
    this.stop();
    this.session = session;
    this.connect(session);
  }

  stop() {
    this.session = undefined;
    this.failures = 0;
    this.disconnect();
  }

  private disconnect() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const child = this.child;
    this.child = undefined;
    if (!child) return;
    child.stdin?.destroy();
    child.stdout?.destroy();
    if (child.exitCode === null && !child.killed) {
      try { child.kill(); } catch { /* The helper also exits on stdin EOF. */ }
    }
  }

  private failed(session: Session<T>) {
    this.disconnect();
    const delay = retryDelays[Math.min(this.failures++, retryDelays.length - 1)];
    this.timer = setTimeout(() => this.connect(session), delay);
    session.failed();
  }

  private connect(session: Session<T>) {
    if (session !== this.session) return;
    let child: ReturnType<Launch>;
    try { child = this.child = session.open(); }
    catch { this.failed(session); return; }
    const fail = () => { if (child === this.child) this.failed(session); };
    child.on('error', fail);
    child.once('exit', fail);
    // A failed async spawn can return a ChildProcess without stdio handles.
    child.stdin?.on('error', fail);
    child.stdout?.on('error', fail);
    if (!child.stdin || !child.stdout) return fail();
    child.stdout.once('end', fail);

    let pending = 0, replies = 0, buffer = '';
    const request = () => {
      if (child !== this.child) return;
      pending = ++this.sequence;
      this.timer = setTimeout(fail, 4_000);
      try {
        child.stdin.write(JSON.stringify({ id: pending, ...session.fields?.() }) + '\n');
      } catch { fail(); }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (child !== this.child) return;
      if (!pending || buffer.length + chunk.length > 1024) return fail();
      buffer += chunk;
      if (!buffer.includes('\n')) return;
      if (!buffer.endsWith('\n')) return fail();
      const value = session.decode(buffer, pending);
      if (value === undefined) return fail();
      clearTimeout(this.timer);
      pending = 0;
      buffer = '';
      if (++replies >= 2) this.failures = 0;
      const delay = session.sample(value, replies);
      if (child === this.child) this.timer = setTimeout(request, delay);
    });
    request();
  }
}
