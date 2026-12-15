import { CARE_TIMEZONE } from "@/modules/pr-care/lib/domain";

function parts(date: Date): Record<string, string> {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: CARE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(formatted.map((part) => [part.type, part.value]));
}

/** `YYYY-MM-DD` in Brasília. */
export function careLocalDay(date: Date): string {
  const p = parts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function careLocalHour(date: Date): number {
  return Number(parts(date).hour);
}

/** `DD/MM HH:MM` in Brasília. */
export function careStamp(date: Date): string {
  const p = parts(date);
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

/** `DD/MM` in Brasília. */
export function careShortDay(date: Date): string {
  const p = parts(date);
  return `${p.day}/${p.month}`;
}

/** `DD-MM-YYYY` in Brasília, the format of the merge notice. */
export function careMergeDay(date: Date): string {
  const p = parts(date);
  return `${p.day}-${p.month}-${p.year}`;
}

export function careIsoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}
