/**
 * Date formatting utilities with safe handling of invalid dates
 */

/**
 * Parse a date string as local time.
 *
 * Bare `YYYY-MM-DD` strings are parsed as midnight UTC by the `Date`
 * constructor, which makes them render one day early in UTC- timezones. For
 * those we build the date from local-time components instead. Well-shaped but
 * invalid bare dates (e.g. "2026-13-45") are rejected rather than silently
 * rolled forward by the constructor. Any other input falls back to the native
 * `Date` constructor.
 *
 * Its strict OmniJS twin is `parseDateStrict()` in `lib/sharedUtils.js` (not
 * importable from TS), which the add tools use to reject a bad date before
 * anything is created (#164). Keep the two in sync when changing parsing
 * rules. `parseLocalDate()` in `lib/sharedUtils.js`, which the other scripts
 * use, stays lenient (it rolls invalid dates forward) until #133 hardens it.
 *
 * @param dateString - ISO date string (YYYY-MM-DD or full ISO), or null/undefined
 * @returns A local-time Date, or null if the input is missing or invalid
 */
export function parseLocalDate(dateString: string | null | undefined): Date | null {
  if (!dateString) return null;

  const bareDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (bareDate) {
    const [, y, m, d] = bareDate.map(Number);
    const date = new Date(y, m - 1, d);
    // new Date(0..99, ...) maps to years 1900..1999; force the literal year so
    // dates in years 0-99 round-trip instead of being rejected by the guard below.
    if (y < 100) date.setFullYear(y);
    // new Date(y, m-1, d) silently rolls overflow forward (month 13 -> next year,
    // day 45 -> next month), so a well-shaped but invalid string like "2026-13-45"
    // would yield a bogus date that isNaN can't catch. Reject anything that doesn't
    // round-trip, matching the old new Date("2026-13-45") -> null behaviour.
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
      return null;
    }
    return date;
  }

  const date = new Date(dateString);
  return isNaN(date.getTime()) ? null : date;
}

/**
 * Safely formats a date string to locale date string.
 * Returns null for invalid, null, or undefined date inputs.
 *
 * @param dateString - ISO date string, or null/undefined
 * @returns Formatted date string or null if invalid
 */
export function formatDateSafe(dateString: string | null | undefined): string | null {
  const date = parseLocalDate(dateString);
  return date ? date.toLocaleDateString() : null;
}

/**
 * Formats a date string as ISO 8601 in the server's local time, with the
 * offset from UTC in force on that date: `YYYY-MM-DDTHH:MM:SS±HH:MM` (#139).
 * Seconds are always shown and milliseconds left out, UTC is written `+00:00`
 * rather than `Z`, and the year is padded to four digits. Parses as
 * {@link formatDateSafe} does, and returns null for the same inputs.
 *
 * A date from before its zone had a standard time has an offset that isn't a
 * whole number of minutes. The offset is shown cut to whole minutes while the
 * local fields keep the seconds, so such a date shows an odd offset, such as
 * `1800-01-01T04:07:02-07:52` in America/Los_Angeles. That is expected: the
 * year is what marks such a date as wrong.
 *
 * @param dateString - ISO date string (YYYY-MM-DD or full ISO), or null/undefined
 * @returns The local date-time with its offset, or null if the input is missing or invalid
 */
export function formatDateTimeSafe(dateString: string | null | undefined): string | null {
  const date = parseLocalDate(dateString);
  if (!date) return null;

  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  // getTimezoneOffset() is in minutes and positive west of UTC, the opposite
  // of the ISO sign. Math.trunc keeps the offset in whole minutes.
  const minutesEast = -date.getTimezoneOffset();
  const sign = minutesEast >= 0 ? '+' : '-';
  const offset = Math.trunc(Math.abs(minutesEast));

  return (
    `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(offset / 60))}:${pad(offset % 60)}`
  );
}

/**
 * Forecast bucket for a task's date relative to "now".
 */
export type ForecastDateCategory = 'OVERDUE' | 'TODAY' | 'TOMORROW' | 'FUTURE';

/**
 * Classify a (local-time) date relative to a reference time, by calendar day.
 *
 * Both `date` and `now` are reduced to their local calendar day before
 * comparison, so a task due today classifies as TODAY for the viewer's local day
 * regardless of timezone. TOMORROW uses calendar arithmetic (not a fixed +24h) so
 * it stays correct across DST transitions, where a local day is 23h or 25h long.
 * Parse bare `YYYY-MM-DD` keys with {@link parseLocalDate} (as the callers do) so
 * they land on local midnight.
 *
 * @param date - The date to classify (only its local calendar day matters)
 * @param now - Reference time (defaults to the current time)
 * @returns The forecast category
 */
export function classifyForecastDate(
  date: Date,
  now: Date = new Date()
): ForecastDateCategory {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1); // calendar arithmetic — DST-safe, unlike +24h

  const day = new Date(date);
  day.setHours(0, 0, 0, 0);

  if (day.getTime() === today.getTime()) return 'TODAY';
  if (day.getTime() === tomorrow.getTime()) return 'TOMORROW';
  if (day < today) return 'OVERDUE';
  return 'FUTURE';
}
