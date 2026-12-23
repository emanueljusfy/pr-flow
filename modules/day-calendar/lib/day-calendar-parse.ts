import ical, { type CalendarResponse, type VEvent } from "node-ical";
import type { DayCalendarEvent } from "@/modules/day-calendar/lib/day-calendar-validation";
import { zonedDayUtcRange } from "@/modules/day-calendar/lib/day-calendar-timezone";

function summaryText(value: VEvent["summary"] | unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (
    value &&
    typeof value === "object" &&
    "val" in value &&
    typeof (value as { val: unknown }).val === "string"
  ) {
    return (value as { val: string }).val.trim();
  }
  return "";
}

function locationText(value: VEvent["location"] | unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (
    value &&
    typeof value === "object" &&
    "val" in value &&
    typeof (value as { val: unknown }).val === "string"
  ) {
    const trimmed = (value as { val: string }).val.trim();
    return trimmed || null;
  }
  return null;
}

function isCancelled(status: unknown): boolean {
  return typeof status === "string" && status.toUpperCase() === "CANCELLED";
}

/**
 * Whether a timed event touches the day range. The end is exclusive, so an
 * event ending exactly at midnight does not leak into the next day; a
 * zero-duration event belongs to the day its instant falls in.
 */
function overlapsRange(
  start: Date,
  end: Date,
  from: Date,
  to: Date
): boolean {
  const startMs = start.getTime();
  const endMs = end.getTime();
  if (endMs <= startMs) {
    return startMs >= from.getTime() && startMs <= to.getTime();
  }
  return startMs <= to.getTime() && endMs > from.getTime();
}

/**
 * Day key of a DATE value. node-ical builds those as midnight in the process
 * time zone, so the calendar day is read back from the local components.
 */
function floatingDayKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Whether an all-day event covers the calendar day. DATE values name a day,
 * not an instant, so they are compared as day keys instead of going through
 * the time zone of the calendar. DTEND is exclusive (a one-day event on the
 * 10th ends on the 11th).
 */
function allDayCoversDay(start: Date, end: Date, dayKey: string): boolean {
  const startKey = floatingDayKey(start);
  const endKey = floatingDayKey(end);
  if (endKey <= startKey) {
    return startKey === dayKey;
  }
  return startKey <= dayKey && dayKey < endKey;
}

/** The same calendar day as seen by DATE values (midnight in the process time zone). */
function floatingDayRange(dayKey: string): { from: Date; to: Date } {
  const [year, month, day] = dayKey.split("-").map(Number);
  return {
    from: new Date(year, month - 1, day, 0, 0, 0, 0),
    to: new Date(year, month - 1, day, 23, 59, 59, 999)
  };
}

function toEventDto(input: {
  uid: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
}): DayCalendarEvent | null {
  const title = input.title.trim();
  if (!title) {
    return null;
  }

  return {
    uid: input.uid,
    title,
    startsAt: input.start.toISOString(),
    endsAt: input.end.toISOString(),
    allDay: input.allDay,
    location: input.location
  };
}

/** Parse the whole feed. Expensive on a real calendar: callers should keep the result. */
export function parseIcsCalendar(icsText: string): CalendarResponse {
  return ical.sync.parseICS(icsText);
}

/** Parse ICS text and return events that overlap the local calendar day. */
export function listDayEventsFromIcs(
  icsText: string,
  dayKey: string,
  timeZone: string
): DayCalendarEvent[] {
  return listDayEventsFromCalendar(parseIcsCalendar(icsText), dayKey, timeZone);
}

/**
 * Events of an already parsed feed that overlap the local calendar day.
 * Recurring masters are expanded via node-ical; RECURRENCE-ID overrides apply.
 */
export function listDayEventsFromCalendar(
  parsed: CalendarResponse,
  dayKey: string,
  timeZone: string
): DayCalendarEvent[] {
  const { from, to } = zonedDayUtcRange(dayKey, timeZone);
  const events = Object.values(parsed).filter(
    (entry): entry is VEvent =>
      entry !== undefined &&
      typeof entry === "object" &&
      "type" in entry &&
      entry.type === "VEVENT"
  );

  const collected: DayCalendarEvent[] = [];
  const seen = new Set<string>();

  for (const event of events) {
    if (isCancelled(event.status)) {
      continue;
    }

    // Overrides are applied while expanding the master; skip orphans here.
    if (event.recurrenceid && !event.rrule) {
      continue;
    }

    const allDay = event.datetype === "date";

    if (event.rrule) {
      const window = allDay ? floatingDayRange(dayKey) : { from, to };
      const instances = ical.expandRecurringEvent(event, {
        from: window.from,
        to: window.to,
        expandOngoing: true,
        includeOverrides: true,
        excludeExdates: true
      });

      for (const instance of instances) {
        if (isCancelled(instance.event.status)) {
          continue;
        }
        const start = instance.start;
        const end = instance.end ?? instance.start;
        const inDay = instance.isFullDay
          ? allDayCoversDay(start, end, dayKey)
          : overlapsRange(start, end, from, to);
        if (!inDay) {
          continue;
        }
        const dto = toEventDto({
          uid: `${event.uid}:${start.toISOString()}`,
          title: summaryText(instance.summary ?? event.summary),
          start,
          end,
          allDay: Boolean(instance.isFullDay),
          location: locationText(instance.event.location ?? event.location)
        });
        if (!dto || seen.has(dto.uid)) {
          continue;
        }
        seen.add(dto.uid);
        collected.push(dto);
      }
      continue;
    }

    if (!event.start) {
      continue;
    }

    const start = event.start;
    const end = event.end ?? event.start;
    const inDay = allDay
      ? allDayCoversDay(start, end, dayKey)
      : overlapsRange(start, end, from, to);
    if (!inDay) {
      continue;
    }

    const dto = toEventDto({
      uid: `${event.uid}:${start.toISOString()}`,
      title: summaryText(event.summary),
      start,
      end,
      allDay,
      location: locationText(event.location)
    });
    if (!dto || seen.has(dto.uid)) {
      continue;
    }
    seen.add(dto.uid);
    collected.push(dto);
  }

  collected.sort((a, b) => {
    if (a.allDay !== b.allDay) {
      return a.allDay ? -1 : 1;
    }
    return a.startsAt.localeCompare(b.startsAt) || a.title.localeCompare(b.title);
  });

  return collected;
}
