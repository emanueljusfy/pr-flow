import { readFileSync } from "node:fs";
import { join } from "node:path";
import ical from "node-ical";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listDayEventsFromIcs } from "@/modules/day-calendar/lib/day-calendar-parse";
import {
  clearDayCalendarIcsCache,
  getDayCalendar
} from "@/modules/day-calendar/lib/day-calendar-service";
import {
  calendarDayKeyInTimeZone,
  zonedDayUtcRange
} from "@/modules/day-calendar/lib/day-calendar-timezone";
import { formatDayCalendarTimeRange } from "@/modules/day-calendar/lib/day-calendar-labels";
import { dayCalendarIcalUrlSchema } from "@/modules/day-calendar/lib/day-calendar-validation";

const FIXTURE = readFileSync(
  join(process.cwd(), "tests/fixtures/day-calendar-sample.ics"),
  "utf8"
);

describe("day-calendar timezone", () => {
  it("formats the local day key in America/Sao_Paulo", () => {
    const instant = new Date("2026-07-30T02:30:00.000Z");
    expect(calendarDayKeyInTimeZone(instant, "America/Sao_Paulo")).toBe("2026-07-29");
    expect(calendarDayKeyInTimeZone(new Date("2026-07-30T03:00:00.000Z"), "America/Sao_Paulo")).toBe(
      "2026-07-30"
    );
  });

  it("builds a UTC range covering the local day", () => {
    const { from, to } = zonedDayUtcRange("2026-07-30", "America/Sao_Paulo");
    expect(from.toISOString()).toBe("2026-07-30T03:00:00.000Z");
    expect(to.toISOString()).toBe("2026-07-31T02:59:59.999Z");
  });
});

describe("day-calendar parse", () => {
  it("lists timed, all-day and recurring events for the day and skips cancelled", () => {
    const events = listDayEventsFromIcs(FIXTURE, "2026-07-30", "America/Sao_Paulo");
    expect(events.map((event) => event.title)).toEqual([
      "Feriado interno",
      "Daily Jornada",
      "Almoço"
    ]);
    expect(events[0]?.allDay).toBe(true);
    expect(events[1]?.location).toBe("Meet");
    expect(events.some((event) => event.title === "Cancelado")).toBe(false);
    expect(events.some((event) => event.title === "Amanhã")).toBe(false);
  });
});

describe("day-calendar all-day events", () => {
  // DATE values are floating: they name a calendar day, not an instant, and DTEND is exclusive.
  const ALL_DAY_ICS = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:single@pr-flow.test",
    "DTSTART;VALUE=DATE:20260710",
    "DTEND;VALUE=DATE:20260711",
    "SUMMARY:Single day",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:no-end@pr-flow.test",
    "DTSTART;VALUE=DATE:20260710",
    "SUMMARY:No end",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:multi@pr-flow.test",
    "DTSTART;VALUE=DATE:20260714",
    "DTEND;VALUE=DATE:20260717",
    "SUMMARY:Three days",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:weekly@pr-flow.test",
    "DTSTART;VALUE=DATE:20260720",
    "DTEND;VALUE=DATE:20260721",
    "RRULE:FREQ=WEEKLY;COUNT=3",
    "EXDATE;VALUE=DATE:20260727",
    "SUMMARY:Weekly",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:weekly-two-days@pr-flow.test",
    "DTSTART;VALUE=DATE:20260801",
    "DTEND;VALUE=DATE:20260803",
    "RRULE:FREQ=WEEKLY;COUNT=2",
    "SUMMARY:Weekend",
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");

  // Zones on both sides of whatever zone the test process runs in.
  const TIME_ZONES = ["America/Sao_Paulo", "UTC", "Asia/Tokyo", "Pacific/Honolulu"];

  function titlesOn(dayKey: string, timeZone: string): string[] {
    return listDayEventsFromIcs(ALL_DAY_ICS, dayKey, timeZone).map((event) => event.title);
  }

  it.each(TIME_ZONES)("lists a one-day event only on its own day in %s", (timeZone) => {
    expect(titlesOn("2026-07-09", timeZone)).toEqual([]);
    expect(titlesOn("2026-07-10", timeZone)).toEqual(["No end", "Single day"]);
    expect(titlesOn("2026-07-11", timeZone)).toEqual([]);
  });

  it.each(TIME_ZONES)("lists a multi-day event on every day before DTEND in %s", (timeZone) => {
    expect(titlesOn("2026-07-13", timeZone)).toEqual([]);
    expect(titlesOn("2026-07-14", timeZone)).toEqual(["Three days"]);
    expect(titlesOn("2026-07-15", timeZone)).toEqual(["Three days"]);
    expect(titlesOn("2026-07-16", timeZone)).toEqual(["Three days"]);
    expect(titlesOn("2026-07-17", timeZone)).toEqual([]);
  });

  it.each(TIME_ZONES)("lists recurring all-day instances only on their days in %s", (timeZone) => {
    expect(titlesOn("2026-07-19", timeZone)).toEqual([]);
    expect(titlesOn("2026-07-20", timeZone)).toEqual(["Weekly"]);
    expect(titlesOn("2026-07-21", timeZone)).toEqual([]);
    // EXDATE drops the second instance.
    expect(titlesOn("2026-07-27", timeZone)).toEqual([]);
    expect(titlesOn("2026-08-02", timeZone)).toEqual(["Weekend"]);
    expect(titlesOn("2026-08-03", timeZone)).toEqual(["Weekly"]);
    expect(titlesOn("2026-08-04", timeZone)).toEqual([]);
    expect(titlesOn("2026-08-07", timeZone)).toEqual([]);
    expect(titlesOn("2026-08-08", timeZone)).toEqual(["Weekend"]);
    expect(titlesOn("2026-08-09", timeZone)).toEqual(["Weekend"]);
    expect(titlesOn("2026-08-10", timeZone)).toEqual([]);
  });

  it("marks the listed events as all-day", () => {
    const events = listDayEventsFromIcs(ALL_DAY_ICS, "2026-07-10", "America/Sao_Paulo");
    expect(events.every((event) => event.allDay)).toBe(true);
  });
});

describe("day-calendar timed events at midnight", () => {
  const ICS = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:late@pr-flow.test",
    "DTSTART;TZID=America/Sao_Paulo:20260710T220000",
    "DTEND;TZID=America/Sao_Paulo:20260711T000000",
    "SUMMARY:Ends at midnight",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:instant@pr-flow.test",
    "DTSTART;TZID=America/Sao_Paulo:20260711T000000",
    "DTEND;TZID=America/Sao_Paulo:20260711T000000",
    "SUMMARY:Midnight reminder",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:overnight@pr-flow.test",
    "DTSTART;TZID=America/Sao_Paulo:20260712T230000",
    "DTEND;TZID=America/Sao_Paulo:20260713T010000",
    "SUMMARY:Overnight",
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");

  function titlesOn(dayKey: string): string[] {
    return listDayEventsFromIcs(ICS, dayKey, "America/Sao_Paulo").map((event) => event.title);
  }

  it("does not carry an event that ends at midnight into the next day", () => {
    expect(titlesOn("2026-07-10")).toEqual(["Ends at midnight"]);
    expect(titlesOn("2026-07-11")).toEqual(["Midnight reminder"]);
  });

  it("keeps an event that crosses midnight on both days", () => {
    expect(titlesOn("2026-07-12")).toEqual(["Overnight"]);
    expect(titlesOn("2026-07-13")).toEqual(["Overnight"]);
    expect(titlesOn("2026-07-14")).toEqual([]);
  });
});

describe("day-calendar labels", () => {
  it("formats timed ranges and all-day label in pt-BR", () => {
    expect(
      formatDayCalendarTimeRange(
        "2026-07-30T13:00:00.000Z",
        "2026-07-30T13:15:00.000Z",
        false,
        "America/Sao_Paulo"
      )
    ).toBe("10:00 – 10:15");
    expect(
      formatDayCalendarTimeRange(
        "2026-07-30T03:00:00.000Z",
        "2026-07-31T03:00:00.000Z",
        true,
        "America/Sao_Paulo"
      )
    ).toBe("Dia todo");
  });
});

describe("day-calendar validation", () => {
  it("accepts only https Google Calendar private ICS URLs", () => {
    expect(
      dayCalendarIcalUrlSchema.safeParse(
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics"
      ).success
    ).toBe(true);
    expect(dayCalendarIcalUrlSchema.safeParse("http://calendar.google.com/x").success).toBe(
      false
    );
    expect(dayCalendarIcalUrlSchema.safeParse("https://evil.example/cal.ics").success).toBe(
      false
    );
  });
});

describe("day-calendar service", () => {
  afterEach(() => {
    clearDayCalendarIcsCache();
  });

  it("returns missing_config when the env URL is absent", async () => {
    const result = await getDayCalendar(undefined, {
      env: {},
      now: new Date("2026-07-30T15:00:00.000Z")
    });
    expect(result.status).toBe("missing_config");
  });

  it("returns today's events from a fetched ICS feed", async () => {
    const result = await getDayCalendar("2026-07-30", {
      env: {
        GOOGLE_CALENDAR_ICAL_URL:
          "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics",
        SUMMARY_CRON_TZ: "America/Sao_Paulo"
      },
      fetchIcs: async () => FIXTURE
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      return;
    }
    expect(result.day).toBe("2026-07-30");
    expect(result.events.map((event) => event.title)).toEqual([
      "Feriado interno",
      "Daily Jornada",
      "Almoço"
    ]);
  });

  it("reuses the in-memory ICS cache within the TTL", async () => {
    let fetches = 0;
    const env = {
      GOOGLE_CALENDAR_ICAL_URL:
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics"
    };
    const fetchIcs = async () => {
      fetches += 1;
      return FIXTURE;
    };

    await getDayCalendar("2026-07-30", { env, fetchIcs });
    await getDayCalendar("2026-07-30", { env, fetchIcs });
    expect(fetches).toBe(1);
  });

  it("serves the cached feed after the TTL while the refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const env = {
      GOOGLE_CALENDAR_ICAL_URL:
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics"
    };

    await getDayCalendar("2026-07-30", { env, fetchIcs: async () => FIXTURE });
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);

    const result = await getDayCalendar("2026-07-30", {
      env,
      fetchIcs: async () => {
        throw new Error("ETIMEDOUT");
      }
    });

    expect(result.status).toBe("ok");
  });

  it("parses the feed once across repeated calls and days", async () => {
    const parseSpy = vi.spyOn(ical.sync, "parseICS");
    const env = {
      GOOGLE_CALENDAR_ICAL_URL:
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics",
      SUMMARY_CRON_TZ: "America/Sao_Paulo"
    };
    const fetchIcs = async () => FIXTURE;

    try {
      const first = await getDayCalendar("2026-07-30", { env, fetchIcs });
      const second = await getDayCalendar("2026-07-30", { env, fetchIcs });
      const nextDay = await getDayCalendar("2026-07-31", { env, fetchIcs });

      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(second).toEqual(first);
      const nextDayTitles =
        nextDay.status === "ok" ? nextDay.events.map((event) => event.title) : [];
      expect(nextDayTitles).toContain("Amanhã");
      expect(nextDayTitles).not.toContain("Daily Jornada");
    } finally {
      parseSpy.mockRestore();
    }
  });

  it("follows the local day across midnight without re-parsing", async () => {
    const parseSpy = vi.spyOn(ical.sync, "parseICS");
    const env = {
      GOOGLE_CALENDAR_ICAL_URL:
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics",
      SUMMARY_CRON_TZ: "America/Sao_Paulo"
    };
    const fetchIcs = async () => FIXTURE;

    try {
      const before = await getDayCalendar(undefined, {
        env,
        fetchIcs,
        now: new Date("2026-07-31T02:59:00.000Z")
      });
      const after = await getDayCalendar(undefined, {
        env,
        fetchIcs,
        now: new Date("2026-07-31T03:01:00.000Z")
      });

      expect(before.status === "ok" && before.day).toBe("2026-07-30");
      expect(after.status === "ok" && after.day).toBe("2026-07-31");
      const titles = (result: typeof before) =>
        result.status === "ok" ? result.events.map((event) => event.title) : [];
      expect(titles(before)).toContain("Daily Jornada");
      expect(titles(after)).toContain("Amanhã");
      expect(titles(after)).not.toContain("Daily Jornada");
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it("re-parses and drops the memoized day once the feed is refreshed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const parseSpy = vi.spyOn(ical.sync, "parseICS");
    const env = {
      GOOGLE_CALENDAR_ICAL_URL:
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics",
      SUMMARY_CRON_TZ: "America/Sao_Paulo"
    };
    const updated = FIXTURE.replace("SUMMARY:Daily Jornada", "SUMMARY:Daily renomeada");
    const titles = (result: Awaited<ReturnType<typeof getDayCalendar>>) =>
      result.status === "ok" ? result.events.map((event) => event.title) : null;

    try {
      await getDayCalendar("2026-07-30", { env, fetchIcs: async () => FIXTURE });
      vi.setSystemTime(Date.now() + 6 * 60 * 1000);

      // Stale: answers from the old feed and refreshes in the background.
      const stale = await getDayCalendar("2026-07-30", { env, fetchIcs: async () => updated });
      expect(titles(stale)).toContain("Daily Jornada");

      await vi.waitFor(() => expect(parseSpy).toHaveBeenCalledTimes(2));
      const refreshed = await getDayCalendar("2026-07-30", {
        env,
        fetchIcs: async () => updated
      });

      expect(titles(refreshed)).toContain("Daily renomeada");
      expect(titles(refreshed)).not.toContain("Daily Jornada");
      expect(parseSpy).toHaveBeenCalledTimes(2);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it("parses again after clearDayCalendarIcsCache", async () => {
    const parseSpy = vi.spyOn(ical.sync, "parseICS");
    const env = {
      GOOGLE_CALENDAR_ICAL_URL:
        "https://calendar.google.com/calendar/ical/user%40example.com/private-abc/basic.ics"
    };
    const fetchIcs = async () => FIXTURE;

    try {
      await getDayCalendar("2026-07-30", { env, fetchIcs });
      clearDayCalendarIcsCache();
      await getDayCalendar("2026-07-30", { env, fetchIcs });
      expect(parseSpy).toHaveBeenCalledTimes(2);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it("downloads ICS over IPv4 https and follows a redirect", async () => {
    const { createServer } = await import("node:http");
    const { fetchIcsOverHttps } = await import(
      "@/modules/day-calendar/lib/day-calendar-service"
    );

    const server = createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "/final.ics" });
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/calendar" });
      res.end(FIXTURE);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("expected TCP address");
    }

    try {
      const body = await fetchIcsOverHttps(
        `http://127.0.0.1:${address.port}/redirect`
      );
      expect(body).toContain("BEGIN:VCALENDAR");
      expect(body).toContain("Daily Jornada");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
