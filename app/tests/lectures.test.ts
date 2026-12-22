import { describe, expect, it } from "vitest";

import { byMonth, dayFormat } from "../src/job/lectures";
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
    expect(dayFormat(HISTORY_ROWS, 2026)("2026-10-02")).toBe("2 Oct");
    expect(dayFormat(HISTORY_ROWS, 2027)("2026-10-02")).toBe("2 Oct 2026");
  });
});
