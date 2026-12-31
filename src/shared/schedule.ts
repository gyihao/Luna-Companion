// SPDX-License-Identifier: MPL-2.0
export type ScheduleRepeat = 'once' | 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'monthly';
export type ScheduleDraft = { title: string; date: string; time: string; repeat: ScheduleRepeat };
export type ScheduleCommand =
  | { action: 'add'; draft: ScheduleDraft }
  | { action: 'edit'; id: string; draft: ScheduleDraft }
  | { action: 'delete' | 'done' | 'snooze'; id: string };
export type ScheduleRow = ScheduleDraft & {
  id: string;
  status: 'upcoming' | 'due' | 'snoozed' | 'done';
  at: number;
  next: number | null;
  completedToday: boolean;
};
export type ScheduleView = {
  revision: number;
  today: string;
  count: number;
  pending: number;
  next: number | null;
  rows?: ScheduleRow[];
  openAgenda?: boolean;
};
export type ScheduleResult = { view: ScheduleView } | { error: string };
// A one-shot reminder never contains task data, even an identifier.
export type ScheduleCue = { revision: number; issuedAt: number };
export const snoozeMinutes = 10;
export const titleLimit = 100;
export const scheduleLimit = 200;

const pad = (n: number) => String(n).padStart(2, '0');
export function localDay(at: number) {
  const d = new Date(at);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
}
export function localTime(at: number) {
  const d = new Date(at);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}
export function dayTime(day: string, time: string, mode: 'strict' | 'stored' = 'strict') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '1970-01-01' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    return NaN;
  const at = new Date(day + 'T' + time + ':00').getTime();
  // A saved 02:30 can land inside a spring-forward gap after travel. Use
  // the local calendar's forward shift for that occurrence only. New input
  // still requires an actual local minute, and invalid dates always fail.
  return localDay(at) === day && (mode === 'stored' || localTime(at) === time) ? at : NaN;
}
