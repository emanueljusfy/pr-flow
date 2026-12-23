import { afterEach, describe, expect, it } from "vitest";
import { formatSprintDateRange, sprintOptionLabel } from "@/modules/jira/lib/jira-sprint-dates";

const RUNTIME_ZONES = ["UTC", "America/Sao_Paulo", "Asia/Tokyo", "Pacific/Kiritimati", "Pacific/Pago_Pago"];

describe("jira sprint dates", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    if (originalTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTz;
    }
  });

  it.each(RUNTIME_ZONES)("formats the range as app-zone calendar days when the process runs in %s", (zone) => {
    process.env.TZ = zone;
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);

    // 01:30Z is still the previous evening in Sao Paulo.
    const sprint = { startDate: "2026-05-18T01:30:00.000Z", endDate: "2026-05-29T23:30:00.000Z" };

    expect(formatSprintDateRange(sprint, "America/Sao_Paulo")).toBe("17 mai – 29 mai 2026");
    expect(formatSprintDateRange(sprint, "Asia/Tokyo")).toBe("18 mai – 30 mai 2026");
  });

  it("keeps the year of the end date across a year boundary", () => {
    const sprint = { startDate: "2026-12-28T12:00:00.000Z", endDate: "2027-01-01T02:00:00.000Z" };

    expect(formatSprintDateRange(sprint, "America/Sao_Paulo")).toBe("28 dez – 31 dez 2026");
  });

  it("marks a missing or invalid boundary and returns null when there are no dates", () => {
    expect(formatSprintDateRange({ startDate: null, endDate: "2026-05-29T12:00:00.000Z" }, "UTC")).toBe(
      "? – 29 mai 2026"
    );
    expect(formatSprintDateRange({ startDate: "not a date", endDate: null }, "UTC")).toBe("? – ?");
    expect(formatSprintDateRange({ startDate: null, endDate: null }, "UTC")).toBeNull();
  });

  it("appends the range to the sprint name only when there are dates", () => {
    const base = { id: 1, name: "Sprint 24", state: "active" as const };

    expect(
      sprintOptionLabel(
        { ...base, startDate: "2026-05-18T12:00:00.000Z", endDate: "2026-05-29T12:00:00.000Z" },
        "America/Sao_Paulo"
      )
    ).toBe("Sprint 24 (18 mai – 29 mai 2026)");
    expect(sprintOptionLabel({ ...base, startDate: null, endDate: null }, "America/Sao_Paulo")).toBe("Sprint 24");
  });
});
