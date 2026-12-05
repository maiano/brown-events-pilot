const date = '(\\d{4})-(\\d{2})-(\\d{2})';
const inputPattern = new RegExp(
  `^${date}(?:T(\\d{2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d{1,7}))?)?(Z|[+-]\\d{2}:\\d{2})?)?$`,
);
const storedPattern = new RegExp(`^${date} (\\d{2}):(\\d{2}):(\\d{2})(?:\\.(\\d{1,6}))?$`);

export class TimestampInputError extends Error {
  constructor() {
    super('Expected a finite ISO date or date-time in the supported range');
  }
}

export class TimestampOutputError extends Error {
  constructor() {
    super('Stored timestamp has no supported response representation');
  }
}

function daysInMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function validCalendar(year: number, month: number, day: number, hour: number, minute: number, second: number): boolean {
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12 &&
    day >= 1 && day <= daysInMonth(year, month) && hour <= 23 && minute <= 59 && second <= 59;
}

/** Normalize to fixed-width UTC calendar text for SQL binding and chronological comparison. */
export function normalizeTimestamp(input: unknown): string {
  const match = typeof input === 'string' && inputPattern.exec(input);
  if (!match || match[0] !== input) throw new TimestampInputError();

  const [, y, m, d, h = '00', min = '00', sec = '00', fraction = '', zone = 'Z'] = match;
  let year = Number(y);
  let month = Number(m);
  let day = Number(d);
  const hour = Number(h);
  const minute = Number(min);
  if (!validCalendar(year, month, day, hour, minute, Number(sec))) throw new TimestampInputError();

  let utcMinutes = hour * 60 + minute;
  if (zone !== 'Z') {
    const offsetHours = Number(zone.slice(1, 3));
    const offsetMinutes = Number(zone.slice(4));
    const offset = offsetHours * 60 + offsetMinutes;
    // The legacy .NET offset range is inclusive of both +14:00 and -14:00.
    if (offsetMinutes > 59 || offset > 14 * 60) throw new TimestampInputError();
    utcMinutes += zone[0] === '+' ? -offset : offset;
  }

  if (utcMinutes < 0) {
    utcMinutes += 1440;
    if (--day === 0) {
      if (--month === 0) {
        year--;
        month = 12;
      }
      day = daysInMonth(year, month);
    }
  } else if (utcMinutes >= 1440) {
    utcMinutes -= 1440;
    if (++day > daysInMonth(year, month)) {
      day = 1;
      if (++month === 13) {
        year++;
        month = 1;
      }
    }
  }
  if (year < 1 || year > 9999) throw new TimestampInputError();

  const [mm, dd, hh, mi] = [month, day, Math.floor(utcMinutes / 60), utcMinutes % 60]
    .map((part) => String(part).padStart(2, '0'));
  return `${String(year).padStart(4, '0')}-${mm}-${dd} ${hh}:${mi}:${sec}.${fraction.slice(0, 6).padEnd(6, '0')}`;
}

/** Format a finite PostgreSQL ISO text projection at the response boundary. */
export function formatStoredTimestamp(value: string): string {
  const match = storedPattern.exec(value);
  // Historical infinity tokens stay intact in projections and fail at the response boundary.
  if (!match || match[0] !== value) throw new TimestampOutputError();

  const [, year, month, day, hour, minute, second, fraction = ''] = match;
  if (!validCalendar(+year, +month, +day, +hour, +minute, +second)) throw new TimestampOutputError();

  const significant = fraction.replace(/0+$/, '');
  return `${year}-${month}-${day}T${hour}:${minute}:${second}${significant ? `.${significant}` : ''}`;
}
