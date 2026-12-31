// SPDX-License-Identifier: MPL-2.0
export function parseTimeMinutes(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const h = Math.round(value);
    if (h >= 0 && h <= 23) return h * 60;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
    if (m) {
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) return h * 60 + min;
    }
  }
  return ((Math.round(fallback) % 1440) + 1440) % 1440;
}

export function formatTimeMinutes(minutes: number): string {
  const norm = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

export function normalizeClockTime(value: unknown, fallback: string): string {
  const fb = parseTimeMinutes(fallback, 0);
  return formatTimeMinutes(parseTimeMinutes(value, fb));
}

export function inTimeWindow(nowMinutes: number, startMinutes: number, endMinutes: number): boolean {
  const now = ((Math.round(nowMinutes) % 1440) + 1440) % 1440;
  const start = ((Math.round(startMinutes) % 1440) + 1440) % 1440;
  const end = ((Math.round(endMinutes) % 1440) + 1440) % 1440;
  if (start === end) return false;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

export function nightBucketDay(date: Date, startMinutes: number, endMinutes: number): string {
  const d = new Date(date.getTime());
  const nowMin = d.getHours() * 60 + d.getMinutes();
  const start = ((Math.round(startMinutes) % 1440) + 1440) % 1440;
  const end = ((Math.round(endMinutes) % 1440) + 1440) % 1440;
  if (start > end && nowMin < end) {
    d.setDate(d.getDate() - 1);
  }
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
