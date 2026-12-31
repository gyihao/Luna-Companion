// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { maxArchive, sealArchive, unsealArchive } from './archive-codec';
import { normalizeManor } from '../shared/manor';
import type { ArchiveAction, ArchiveResult, ArchiveSummary, ArchiveSource } from '../shared/archive';
import type { LunaSettings, PersonaTone } from '../shared/types';
import type { SharedMemory } from './memory';

type Memory = Pick<SharedMemory, 'archive' | 'previewArchive' | 'restoreArchive' | 'onArchiveChange' | 'beforeArchiveRemoval'>;
interface Host {
  dir: string;
  get(): LunaSettings;
  save(patch: Partial<LunaSettings>): void;
  ready(): boolean;
  pick(save: boolean): Promise<string | undefined>;
  protect(text: string): Buffer;
  unlock(data: Buffer): string;
  stop(): void;
  restored(): void;
}
interface Snapshot {
  version: 1;
  created: number;
  data: unknown;
  style?: { manor: LunaSettings['manor']; tone: PersonaTone };
}
type Pending = { snapshot: Snapshot; token: string; expires: number; summary: ArchiveSummary };
function decode(text: string): Snapshot {
  if (Buffer.byteLength(text) > maxArchive) throw Error();
  const value = JSON.parse(text);
  if (value?.version !== 1 || !Number.isSafeInteger(value.created) || value.created < 0 ||
      value.created > 8640000000000000 || !value.data || typeof value.data !== 'object') throw Error();
  const style = value.style;
  if (style && (!style.manor || !['balanced-warm', 'classic-tsundere', 'gentle-companion'].includes(style.tone)))
    throw Error();
  return { version: 1, created: value.created, data: value.data,
    ...(style && { style: { manor: normalizeManor(style.manor), tone: style.tone } }) };
}
function write(file: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > maxArchive) throw Error();
  const temp = file + '.' + randomUUID() + '.part';
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temp, file);
  } catch (e) {
    fs.rmSync(temp, { force: true });
    throw e;
  }
}
function read(file: string) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > maxArchive || !stat.size) throw Error();
  const fd = fs.openSync(file, 'r');
  try {
    const data = Buffer.alloc(stat.size);
    let at = 0;
    while (at < data.length) {
      const size = fs.readSync(fd, data, at, data.length - at, at);
      if (!size) throw Error();
      at += size;
    }
    if (fs.fstatSync(fd).size !== data.length) throw Error();
    return data;
  } finally { fs.closeSync(fd); }
}

export class ArchiveVault {
  private pending?: Pending;
  private expiry?: NodeJS.Timeout;
  private timer?: NodeJS.Timeout;
  private epoch = 0;
  private busy = false;
  private failed = false;
  private closed = false;
  private rebuild = false;

  constructor(private memory: Memory, private host: Host, private now = Date.now) {
    memory.beforeArchiveRemoval = () => this.purge();
    memory.onArchiveChange = () => { this.cancel(); this.schedule(); };
  }

  private file(id: Exclude<ArchiveSource, 'file'>) {
    return path.join(this.host.dir, 'luna-' + id + '.protected');
  }
  private snapshot(): Snapshot & { data: ReturnType<Memory['archive']> } {
    const { manor, persona } = this.host.get();
    // No engine profiles, contact names, prompts, transcripts, permissions,
    // UI caches, device locations, language model clients or active sessions.
    return { version: 1, created: this.now(), data: this.memory.archive(),
      style: { manor: normalizeManor(manor), tone: persona.tone } };
  }
  private status(notice = ''): ArchiveResult {
    return { notice: notice || (this.failed ? '最近的自动备份未完成，请检查本机加密和可用空间。' : ''),
      automatic: fs.existsSync(this.file('automatic')), rollback: fs.existsSync(this.file('rollback')) };
  }
  cancel() {
    this.epoch++;
    this.pending = undefined;
    clearTimeout(this.expiry);
  }
  purge() {
    this.cancel();
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const id of ['automatic', 'rollback'] as const) fs.rmSync(this.file(id), { force: true });
    this.failed = false;
  }
  disableAutomatic() {
    this.cancel();
    fs.rmSync(this.file('automatic'), { force: true });
    clearTimeout(this.timer);
    this.timer = undefined;
    this.failed = false;
  }
  // The store calls remove only after publishing the new settings, while
  // SQLite can still abort a retention change. Keep the original protected
  // bytes in memory until both commits finish, never in an extra disk copy.
  withSettingsChange(restriction: boolean, save: (remove: () => void) => void) {
    const saved = new Map<string, Buffer>();
    const removed: string[] = [];
    for (const id of ['automatic', 'rollback'] as const) {
      if (!restriction && id === 'rollback') continue;
      const file = this.file(id);
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat) continue;
      if (!stat.isFile() || stat.size > maxArchive) throw Error('无法安全更新本机备份。');
      saved.set(file, stat.size ? read(file) : Buffer.alloc(0));
    }
    try {
      save(() => {
        for (const file of saved.keys()) {
          fs.rmSync(file);
          removed.push(file);
        }
      });
    } catch (error) {
      let failed = false;
      for (const file of removed) {
        const bytes = saved.get(file)!;
        try {
          if (bytes.length) write(file, bytes);
          else fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
        } catch { failed = true; }
      }
      if (failed) throw Error('恢复本机备份失败，请检查磁盘空间和文件夹权限。');
      throw error;
    }
    this.cancel();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.failed = false;
    this.rebuild = restriction;
  }
  private local(id: 'automatic' | 'rollback', snapshot: Snapshot) {
    const text = JSON.stringify(snapshot);
    if (Buffer.byteLength(text) > maxArchive) throw Error();
    write(this.file(id), this.host.protect(text));
  }
  private flush() {
    this.timer = undefined;
    if (!this.host.get().autoBackup || this.closed) return;
    try { this.local('automatic', this.snapshot()); this.failed = false; }
    catch { this.failed = true; }
  }
  schedule() {
    if (this.timer || this.closed || !this.host.get().autoBackup) return;
    this.timer = setTimeout(() => this.flush(), 30_000);
    this.timer.unref();
  }
  settingsChanged(previous: LunaSettings, next: LunaSettings) {
    this.cancel();
    if (this.rebuild || previous.autoBackup !== next.autoBackup || previous.persona.tone !== next.persona.tone ||
        JSON.stringify(previous.manor) !== JSON.stringify(next.manor)) this.schedule();
    this.rebuild = false;
  }
  close() {
    this.cancel();
    if (this.timer) { clearTimeout(this.timer); this.flush(); }
    this.closed = true;
  }

  async handle(action: ArchiveAction): Promise<ArchiveResult> {
    if (!action || this.closed || !this.host.ready()) {
      this.cancel();
      return { notice: '请重新打开档案迁移。' };
    }
    if (action.type === 'cancel') { this.cancel(); return { notice: '' }; }
    if (this.busy) return { notice: '正在处理另一份档案。' };
    this.busy = true;
    try {
      if (action.type === 'status') return this.status();
      if (action.type === 'restore') return this.restore(action);
      this.cancel();
      const epoch = this.epoch;
      const valid = () => this.host.ready() && !this.closed && epoch === this.epoch;
      if (action.type === 'backup') {
        if (!this.host.get().autoBackup) return this.status('请先保存自动备份开关。');
        clearTimeout(this.timer);
        this.flush();
        return this.status(this.failed ? '' : '本机备份已更新。');
      }
      const save = action.type === 'export';
      if (!save && action.type !== 'preview') throw Error();
      const source = save ? 'file' : action.source;
      let snapshot: Snapshot;
      if (source === 'file') {
        const file = await this.host.pick(save);
        if (!file || !valid()) return this.status('已取消。');
        if (!path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.luna') throw Error();
        if (save) {
          const selected = this.snapshot();
          const bytes = await sealArchive(JSON.stringify(selected), action.password!);
          if (!valid() || selected.data.memories.some(row => row.expires <= this.now()))
            return this.status('资料或窗口已变化，未导出。');
          write(file, bytes);
          return this.status('已导出加密档案，请自行保管文件和密码。');
        }
        snapshot = decode(await unsealArchive(read(file), action.password!));
      } else if (source === 'automatic' || source === 'rollback') {
        snapshot = decode(this.host.unlock(read(this.file(source))));
      } else throw Error();
      if (!valid()) return this.status('资料或窗口已变化，请重新预览。');
      const summary = this.memory.previewArchive(snapshot.data);
      if (!valid()) return this.status('本机资料已更新，请重新预览。');
      const token = randomUUID();
      this.pending = { snapshot, summary, token, expires: this.now() + 10 * 60_000 };
      this.expiry = setTimeout(() => this.cancel(), 10 * 60_000);
      this.expiry.unref();
      return { ...this.status(), preview: { ...summary, token, source, created: snapshot.created, style: !!snapshot.style } };
    } catch {
      return this.status(action.type === 'preview' ? '无法预览。请核对密码、文件完整性、档案版本和本机资料状态。' :
        '操作未完成。请检查本机保护、可用空间和档案状态。');
    } finally { this.busy = false; }
  }

  private restore(action: Extract<ArchiveAction, { type: 'restore' }>): ArchiveResult {
    const p = this.pending;
    this.cancel();
    if (!p || p.token !== action.token || this.now() >= p.expires || typeof action.withStyle !== 'boolean')
      return this.status('预览已失效，请重新预览。');
    const check = this.memory.previewArchive(p.snapshot.data);
    if (JSON.stringify(check) !== JSON.stringify(p.summary) || !this.host.ready())
      return this.status('本机资料或权限已变化，请重新预览。');
    const epoch = this.epoch;
    this.host.stop();
    if (this.epoch !== epoch || !this.host.ready())
      return this.status('本机资料或权限已变化，请重新预览。');
    // Unreadable originals are quarantined by the database adapter. Never
    // overwrite a good local recovery point with an empty failed read.
    const rollback = this.file('rollback');
    // An empty or oversized rollback is already unusable. It must not
    // prevent recovery from a good automatic or portable archive.
    const stat = check.damaged ? undefined : fs.lstatSync(rollback, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw Error();
    const previous = stat && stat.size > 0 && stat.size <= maxArchive ? read(rollback) : undefined;
    if (!check.damaged) this.local('rollback', this.snapshot());
    try { this.memory.restoreArchive(p.snapshot.data); }
    catch (error) {
      // A failed swap must not consume the very backup being restored.
      // A purge or permission change takes precedence over recovery.
      if (!check.damaged && this.epoch === epoch) {
        if (previous) write(rollback, previous);
        else fs.rmSync(rollback, { force: true });
      }
      throw error;
    }
    clearTimeout(this.timer);
    this.timer = undefined;
    this.host.restored();
    this.schedule();
    if (action.withStyle && p.snapshot.style) {
      const { manor, tone } = p.snapshot.style;
      try { this.host.save({ manor, persona: { ...this.host.get().persona, tone } }); }
      catch { return this.status('资料已恢复，界面和语气未能保存。'); }
    }
    return this.status(check.damaged ? '已恢复。原损坏文件已单独保留。' : '已恢复，回退点已保留在本机。');
  }
}
