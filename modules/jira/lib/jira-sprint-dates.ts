import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { calendarDayKeyInTimeZone } from "@/modules/day-calendar/lib/day-calendar-timezone";
import type { JiraSprintDto } from "@/modules/jira/lib/domain";

/**
 * Calendar day of a sprint boundary in `timeZone`, as a date at local noon.
 * Built from explicit year/month/day so formatting it never depends on the runtime zone.
 */
function sprintCalendarDay(iso: string, timeZone: string): Date | null {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(calendarDayKeyInTimeZone(instant, timeZone));
  if (!match) {
    return null;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}

function formatSprintDay(iso: string | null, pattern: string, timeZone: string): string {
  const day = iso ? sprintCalendarDay(iso, timeZone) : null;
  return day ? format(day, pattern, { locale: ptBR }) : "?";
}

/**
 * Sprint range such as "18 mai – 29 mai 2026", as calendar days in the app time zone.
 * The output is the same whatever zone the process runs in, so the server HTML
 * (Docker runs in UTC) and the browser render agree.
 */
export function formatSprintDateRange(
  sprint: Pick<JiraSprintDto, "startDate" | "endDate">,
  timeZone: string
): string | null {
  if (!sprint.startDate && !sprint.endDate) {
    return null;
  }
  try {
    const start = formatSprintDay(sprint.startDate, "d MMM", timeZone);
    const end = formatSprintDay(sprint.endDate, "d MMM yyyy", timeZone);
    return `${start} – ${end}`;
  } catch {
    return null;
  }
}

/** Sprint name with its date range, as shown in the sprint filter. */
export function sprintOptionLabel(sprint: JiraSprintDto, timeZone: string): string {
  const dates = formatSprintDateRange(sprint, timeZone);
  return dates ? `${sprint.name} (${dates})` : sprint.name;
}
