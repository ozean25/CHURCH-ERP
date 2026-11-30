import { BadRequestException } from '@nestjs/common';

/**
 * Conversions between an organization's local calendar (IANA time zone) and
 * UTC instants (DEC-094). Uses only the platform Intl API.
 */

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function assertTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone }).format(0);
  } catch {
    throw new BadRequestException('The organization time zone is not valid.');
  }
}

/** Wall-clock parts of an instant in a time zone. */
function zonedParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/** Offset of the time zone from UTC at an instant, in milliseconds. */
function offsetAt(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The UTC instant of a local date (YYYY-MM-DD) and time (HH:MM) in a time
 * zone. Rejects impossible dates and times that do not exist locally (a
 * daylight-saving gap).
 */
export function localToInstant(date: string, time: string, timeZone: string): Date {
  const d = DATE_PATTERN.exec(date);
  const t = TIME_PATTERN.exec(time);
  if (!d || !t) {
    throw new BadRequestException('Use a date in YYYY-MM-DD and a time in HH:MM format.');
  }
  const [year, month, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [hour, minute] = [Number(t[1]), Number(t[2])];
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(naive);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new BadRequestException('The date does not exist.');
  }
  assertTimeZone(timeZone);
  // Two passes settle the offset around daylight-saving transitions.
  let instant = new Date(naive - offsetAt(new Date(naive), timeZone));
  instant = new Date(naive - offsetAt(instant, timeZone));
  const back = zonedParts(instant, timeZone);
  if (back.year !== year || back.month !== month || back.day !== day || back.hour !== hour || back.minute !== minute) {
    throw new BadRequestException('That time does not exist in the organization time zone.');
  }
  return instant;
}

/** The local date (YYYY-MM-DD) and time (HH:MM) of an instant. */
export function instantToLocal(instant: Date, timeZone: string): { date: string; time: string } {
  const p = zonedParts(instant, timeZone);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    time: `${pad(p.hour)}:${pad(p.minute)}`,
  };
}

/**
 * The instants bounding whole local days from `from` to `to` inclusive:
 * [start of `from`, start of the day after `to`).
 */
export function localDayRange(from: string, to: string, timeZone: string): { start: Date; end: Date } {
  const start = localToInstant(from, '00:00', timeZone);
  const last = localToInstant(to, '00:00', timeZone);
  if (last.getTime() < start.getTime()) {
    throw new BadRequestException('The end date must not be before the start date.');
  }
  const next = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)) + 1));
  const nextDate = next.toISOString().slice(0, 10);
  return { start, end: localToInstant(nextDate, '00:00', timeZone) };
}
