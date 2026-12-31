// SPDX-License-Identifier: MPL-2.0
import type { IpcMain, IpcMainInvokeEvent, MenuItemConstructorOptions as Item } from 'electron';
import type { FocusAction, FocusSnapshot, FocusUpdate } from '../shared/focus-timer';
import type { QuietSnapshot } from '../shared/types';
import type { FocusTimer } from './focus-timer';

// Capture the revision when the menu opens. A stale click cannot cancel a
// different round, nor can two controls advance the same segment twice.
export function focusMenu(timer: Pick<FocusTimer, 'snapshot' | 'command'>, open: () => void): Item[] {
  const { enabled, phase, paused, revision } = timer.snapshot;
  if (!enabled) return [];
  const action = (label: string, id: FocusAction): Item => ({
    label, click: () => { timer.command(id, revision); },
  });
  const submenu: Item[] = [];
  let label = '番茄钟';
  if (phase === 'focus' || phase === 'rest') {
    const segment = phase === 'focus' ? '专注' : '休息';
    label += ' · ' + segment + (paused ? '已暂停' : '中');
    submenu.push(paused ? action('继续' + segment, 'resume') : action('暂停' + segment, 'pause'),
      action('提前结束', 'stop'));
  } else if (phase === 'ready') {
    label += ' · 可以休息了';
    submenu.push(action('开始休息', 'rest'), action('结束本轮', 'stop'));
  } else {
    if (phase === 'finished') label += ' · 休息结束';
    submenu.push(action(phase === 'finished' ? '再来一轮' : '开始专注', 'start'));
  }
  submenu.push({ type: 'separator' }, { label: '查看计时', click: open });
  return [{ label, submenu }];
}

export function canOfferReminder(quiet: QuietSnapshot, visible: boolean, panelOpen: boolean) {
  return visible && !panelOpen && !quiet.manual && !quiet.locked && !quiet.suspended && !quiet.foreground && !quiet.away;
}

export function focusForPet(update: FocusUpdate, quiet: QuietSnapshot, visible: boolean, panelOpen: boolean,
  scheduleNear = false): FocusUpdate {
  if (!scheduleNear && canOfferReminder(quiet, visible, panelOpen)) return update;
  return { snapshot: update.snapshot, issuedAt: update.issuedAt };
}

export function registerFocusControls(ipc: Pick<IpcMain, 'handle'>, timer: Pick<FocusTimer, 'snapshot' | 'command'>,
  authorized: (event: IpcMainInvokeEvent) => boolean, readOnly: (event: IpcMainInvokeEvent) => boolean = () => false) {
  const check = (event: IpcMainInvokeEvent) => {
    if (!authorized(event)) throw new Error('拒绝未授权的窗口请求');
  };
  ipc.handle('luna:get-focus-timer', (event): FocusSnapshot => {
    if (!readOnly(event)) check(event);
    return timer.snapshot;
  });
  ipc.handle('luna:control-focus', (event, action: FocusAction, revision: number): FocusSnapshot => {
    check(event);
    if (!['start', 'rest', 'pause', 'resume', 'stop'].includes(action) || !Number.isSafeInteger(revision) || revision < 0)
      throw new Error('无效的计时操作');
    return timer.command(action, revision);
  });
}
