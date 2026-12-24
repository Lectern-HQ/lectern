import { describe, expect, it } from "vitest";

import { byMonth, dayFormat, sameYear } from "../src/job/lectures";
import { today } from "../src/job/units";
import { HISTORY_ROWS, manyLectures } from "./answers";

describe("the list of lectures", () => {
  it("cuts the lectures where the month changes, and keeps their order", () => {
    const rows = [...manyLectures(12), { ...HISTORY_ROWS[0], id: 99, date: "2025-12-30" }];
    const months = byMonth(rows);
    expect(months.map(({ month, rows: own }) => [month, own.length])).toEqual([
      ["December 2026", 11],
      ["November 2026", 1],
      ["December 2025", 1],
    ]);
    expect(months.flatMap((month) => month.rows)).toEqual(rows);
    expect(byMonth([])).toEqual([]);
  });

  it("leaves the year out only while every lecture is from this year", () => {
    expect(dayFormat(HISTORY_ROWS, "2026-12-22")("2026-10-02")).toBe("2 Oct");
    expect(dayFormat(HISTORY_ROWS, "2027-01-02")("2026-10-02")).toBe("2 Oct 2026");
  });

  it("says Today for this computer's day, whatever the year of the others", () => {
    const late = today(new Date(2026, 9, 2, 23, 59));
    expect(late).toBe("2026-10-02");
    expect(dayFormat(HISTORY_ROWS, late)(late)).toBe("Today");
    const old = [...HISTORY_ROWS, { ...HISTORY_ROWS[0], date: "2025-10-13" }];
    expect(dayFormat(old, late)(late)).toBe("Today");
    expect(sameYear(late)("2026-10-01")).toBe("1 Oct");
  });
});
