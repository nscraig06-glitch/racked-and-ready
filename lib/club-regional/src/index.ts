/** Calendar dates and tee times are wall-clock values, never stored as UTC instants. */
export type RegionalClock = {
  timeZone: string;
  dateFormat: "DD/MM/YYYY" | "MM/DD/YYYY";
  timeFormat: "12h" | "24h";
};
export const DEFAULT_CLOCK: RegionalClock = {
  timeZone: "America/Denver", dateFormat: "DD/MM/YYYY", timeFormat: "12h",
};
export function dateParts(at: Date, timeZone = DEFAULT_CLOCK.timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (name: string) => parts.find(p => p.type === name)!.value;
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}
export function localDate(at = new Date(), timeZone = DEFAULT_CLOCK.timeZone): string {
  const p = dateParts(at, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}
export function localMinutes(at = new Date(), timeZone = DEFAULT_CLOCK.timeZone): number {
  const p = dateParts(at, timeZone);
  return Number(p.hour) * 60 + Number(p.minute);
}
export function calendarDate(date: string, regional: RegionalClock = DEFAULT_CLOCK): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const [, y, m, d] = match;
  return regional.dateFormat === "DD/MM/YYYY" ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}
export function wallTime(time: string, regional: RegionalClock = DEFAULT_CLOCK): string {
  if (!time) return "--:--";
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!match) return time;
  const h = Number(match[1]);
  return regional.timeFormat === "24h" ? `${String(h).padStart(2, "0")}:${match[2]}` :
    `${h % 12 || 12}:${match[2]}${h >= 12 ? "p" : "a"}`;
}
export function instantTime(value: string | number | Date, regional: RegionalClock = DEFAULT_CLOCK): string {
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return String(value);
  const p = dateParts(at, regional.timeZone);
  return wallTime(`${p.hour}:${p.minute}`, regional);
}
export function instantStamp(value: string, regional: RegionalClock = DEFAULT_CLOCK): string {
  if (!value || !Number.isFinite(Date.parse(value))) return value;
  const at = new Date(value);
  return `${calendarDate(localDate(at, regional.timeZone), regional)} · ${instantTime(at, regional)}`;
}
/** IANA rules apply at the tee date, including fractional offsets and DST.
 * On repeated fall-back times choose the earlier occurrence; spring-gap times
 * advance by the gap. Neither policy changes the saved local tee time.
 */
export function teeInstant(date: string, time: string, timeZone = DEFAULT_CLOCK.timeZone): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wall)) return NaN;
  const wallAt = (n: number) => {
    const p = dateParts(new Date(n), timeZone);
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
  };
  const offsets = new Set([-36, 0, 36].map(h => {
    const at = wall + h * 3600000;
    return wallAt(at) - at;
  }));
  const candidates = [...offsets].map(offset => wall - offset).sort((a, b) => a - b);
  return candidates.find(at => wallAt(at) === wall) ??
    candidates.find(at => wallAt(at) > wall) ?? NaN;
}
