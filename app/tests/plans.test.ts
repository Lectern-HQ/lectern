import { describe, expect, it } from "vitest";

import shared from "../shared/plans.json";
import { formatPrice, noteFor, PLANS } from "../src/job/plans";

describe("the plans", () => {
  it("show the design's prices and notes, the yearly ones worked out from the amounts", () => {
    expect(PLANS.map(({ id, price, per, note }) => ({ id, price, per, note }))).toEqual([
      { id: "monthly", price: "€15", per: "a month", note: "Pay month by month and stop whenever you like." },
      { id: "yearly", price: "€100", per: "a year", note: "€8.33 a month, saves €80." },
      { id: "lifetime", price: "€200", per: "once", note: "Pay once. You get every update for as long as we make Lectern." },
    ]);
    expect(PLANS.map((plan) => plan.shortNote)).toEqual([
      "Stop whenever you like",
      "€8.33 a month, saves €80",
      "Every update, no end date",
    ]);
  });

  it("keep the amounts as numbers in the shared file, and no payment link in the window", () => {
    expect(shared.currency).toBe("EUR");
    expect(shared.plans.map((plan) => plan.amount)).toEqual([15, 100, 200]);
    for (const plan of PLANS) expect(plan).not.toHaveProperty("link");
  });

  it("work the yearly note out again when a price changes", () => {
    const yearly = shared.plans[1].note;
    expect(noteFor(yearly, 120, 15)).toBe("€10 a month, saves €60.");
    expect(noteFor(yearly, 100, 12)).toBe("€8.33 a month, saves €44.");
    expect(noteFor(shared.plans[1].shortNote, 120, 15)).toBe("€10 a month, saves €60");
    expect(noteFor("Pay once.", 200, 15)).toBe("Pay once.");
  });

  it("write whole euros without cents and the rest with two decimals", () => {
    expect(formatPrice(15)).toBe("€15");
    expect(formatPrice(100 / 12)).toBe("€8.33");
    expect(formatPrice(7.5)).toBe("€7.50");
  });
});
