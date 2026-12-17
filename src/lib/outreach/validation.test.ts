import { describe, expect, it } from "vitest";
import {
  addLocalCampaignDays,
  computeNextScheduledRun,
  getStartOfLocalDayUtc,
  isValidTimeZone,
} from "./validation";

describe("outreach campaign scheduling", () => {
  it("keeps the configured New York send time when daylight saving starts", () => {
    const nextRun = computeNextScheduledRun("09:00", "America/New_York", {
      // 10:00 EST on the day before the switch, so tomorrow is selected.
      now: new Date("2027-03-13T15:00:00.000Z"),
    });

    // 09:00 EDT is 13:00 UTC, not 14:00 UTC.
    expect(nextRun.toISOString()).toBe("2027-03-14T13:00:00.000Z");
  });

  it("keeps the configured New York send time when daylight saving ends", () => {
    const nextRun = computeNextScheduledRun("09:00", "America/New_York", {
      // 10:00 EDT on the day before the switch, so tomorrow is selected.
      now: new Date("2027-11-06T14:00:00.000Z"),
    });

    // 09:00 EST is 14:00 UTC, not 13:00 UTC.
    expect(nextRun.toISOString()).toBe("2027-11-07T14:00:00.000Z");
  });

  it("schedules follow-ups on the campaign's local send time", () => {
    const dueAt = addLocalCampaignDays(
      new Date("2027-03-13T14:00:00.000Z"), // 09:00 EST
      1,
      "09:00",
      "America/New_York",
    );

    expect(dueAt.toISOString()).toBe("2027-03-14T13:00:00.000Z");
  });

  it("uses the actual local midnight for the daily quota on a DST change day", () => {
    const startOfDay = getStartOfLocalDayUtc(
      new Date("2027-03-14T16:00:00.000Z"), // after New York moves to EDT
      "America/New_York",
    );

    // Midnight was still EST (UTC-5), so the US business day began at 05:00Z.
    expect(startOfDay.toISOString()).toBe("2027-03-14T05:00:00.000Z");
  });

  it("accepts IANA timezones and rejects invalid values", () => {
    expect(isValidTimeZone("America/Chicago")).toBe(true);
    expect(isValidTimeZone("US Eastern Time")).toBe(false);
  });
});
