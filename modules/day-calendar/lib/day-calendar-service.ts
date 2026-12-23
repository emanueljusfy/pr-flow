import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import type { IncomingMessage } from "node:http";
import type { CalendarResponse } from "node-ical";
import { getGoogleCalendarIcalUrl } from "@/modules/day-calendar/lib/day-calendar-config";
import {
  listDayEventsFromCalendar,
  parseIcsCalendar
} from "@/modules/day-calendar/lib/day-calendar-parse";
import {
  calendarDayKeyInTimeZone,
  getDayCalendarTimeZone
} from "@/modules/day-calendar/lib/day-calendar-timezone";
import type {
  DayCalendarEvent,
  DayCalendarResponse
} from "@/modules/day-calendar/lib/day-calendar-validation";
import { parseOptionalDayKey } from "@/modules/day-calendar/lib/day-calendar-validation";
import { ptBR } from "@/modules/messages/pt-BR";
import { createServerCache } from "@/modules/server-cache/lib/server-cache";

const ICS_FETCH_TIMEOUT_MS = 20_000;
const ICS_CACHE_TTL_MS = 5 * 60 * 1000;
/** Past the TTL the feed is served from cache while it refreshes in the background. */
const ICS_STALE_TTL_MS = 24 * 60 * 60 * 1000;
const ICS_MAX_REDIRECTS = 3;

/** Day lists kept per feed; "today" plus the odd explicit `?day=` lookup. */
const DAY_EVENTS_MAX_ENTRIES = 8;

/**
 * The feed is parsed once per download and the day lists are memoized on the
 * same entry, so a refresh (new entry) or a clear drops both together.
 */
type ParsedFeed = {
  calendar: CalendarResponse;
  /** Keyed by `${day}|${timeZone}`. */
  eventsByDay: Map<string, DayCalendarEvent[]>;
};

const icsCache = createServerCache<ParsedFeed>({
  // Not "day-calendar:ics": that store may still hold raw text across dev HMR.
  name: "day-calendar:parsed-feed",
  ttlMs: ICS_CACHE_TTL_MS,
  staleTtlMs: ICS_STALE_TTL_MS,
  maxEntries: 4
});

export type DayCalendarFetchIcs = (url: string) => Promise<string>;

function readResponseBody(response: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    response.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    response.on("error", reject);
  });
}

/**
 * Download ICS with Node's https client forced to IPv4.
 * Undici `fetch` happy-eyeballs often ETIMEDOUT to calendar.google.com
 * inside Docker when IPv6 is advertised but unreachable.
 */
export async function fetchIcsOverHttps(url: string): Promise<string> {
  let currentUrl = url;

  for (let redirect = 0; redirect <= ICS_MAX_REDIRECTS; redirect += 1) {
    const result = await new Promise<
      { kind: "body"; statusCode: number; body: string } | { kind: "redirect"; location: string }
    >((resolve, reject) => {
      const parsed = new URL(currentUrl);
      const get = parsed.protocol === "http:" ? httpGet : httpsGet;
      const req = get(
        currentUrl,
        {
          family: 4,
          timeout: ICS_FETCH_TIMEOUT_MS,
          headers: {
            Accept: "text/calendar, text/plain, */*",
            "User-Agent": "pr-flow-day-calendar/1.0"
          }
        },
        (response) => {
          const statusCode = response.statusCode ?? 0;
          const location = response.headers.location;

          if (statusCode >= 300 && statusCode < 400 && location) {
            response.resume();
            resolve({
              kind: "redirect",
              location: new URL(location, currentUrl).toString()
            });
            return;
          }

          void readResponseBody(response)
            .then((body) => resolve({ kind: "body", statusCode, body }))
            .catch(reject);
        }
      );

      req.on("timeout", () => {
        req.destroy(new Error("ICS fetch timeout"));
      });
      req.on("error", reject);
    });

    if (result.kind === "redirect") {
      currentUrl = result.location;
      continue;
    }

    if (result.statusCode < 200 || result.statusCode >= 300) {
      throw new Error(`ICS HTTP ${result.statusCode}`);
    }

    return result.body;
  }

  throw new Error("ICS fetch redirect limit exceeded");
}

export function clearDayCalendarIcsCache(): void {
  icsCache.clear();
}

function loadFeed(url: string, fetchIcs: DayCalendarFetchIcs): Promise<ParsedFeed> {
  return icsCache.get(url, async () => {
    const text = await fetchIcs(url);
    // Parsing before caching: a bad payload throws and keeps the previous feed.
    return { calendar: parseIcsCalendar(text), eventsByDay: new Map() };
  });
}

function dayEvents(feed: ParsedFeed, day: string, timeZone: string): DayCalendarEvent[] {
  const key = `${day}|${timeZone}`;
  const cached = feed.eventsByDay.get(key);
  if (cached) {
    return cached;
  }

  const events = listDayEventsFromCalendar(feed.calendar, day, timeZone);
  feed.eventsByDay.set(key, events);
  while (feed.eventsByDay.size > DAY_EVENTS_MAX_ENTRIES) {
    const oldest = feed.eventsByDay.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    feed.eventsByDay.delete(oldest);
  }
  return events;
}

export async function getDayCalendar(
  dayRaw?: string,
  options?: {
    now?: Date;
    env?: Record<string, string | undefined>;
    fetchIcs?: DayCalendarFetchIcs;
  }
): Promise<DayCalendarResponse> {
  const env = options?.env ?? process.env;
  const timeZone = getDayCalendarTimeZone(env);
  const now = options?.now ?? new Date();

  const requested = parseOptionalDayKey(dayRaw);
  if (dayRaw !== undefined && dayRaw.trim() !== "" && requested === undefined) {
    return {
      status: "error",
      message: ptBR.dayCalendar.invalidDate
    };
  }

  const day = requested ?? calendarDayKeyInTimeZone(now, timeZone);
  const url = getGoogleCalendarIcalUrl(env);

  if (!url) {
    return {
      status: "missing_config",
      message: ptBR.dayCalendar.missingConfig
    };
  }

  try {
    const feed = await loadFeed(url, options?.fetchIcs ?? fetchIcsOverHttps);
    const events = dayEvents(feed, day, timeZone);
    return {
      status: "ok",
      day,
      timeZone,
      events
    };
  } catch {
    return {
      status: "error",
      message: ptBR.dayCalendar.loadFailed
    };
  }
}
