import { describe, expect, it } from "vitest";

import shared from "../shared/plans.json";
import { formatPrice, noteFor, PLANS } from "../src/job/plans";

describe("the plans", () => {
  it("show the design's prices and notes, the semester and yearly ones worked out from the amounts", () => {
    expect(PLANS.map(({ id, price, per, note }) => ({ id, price, per, note }))).toEqual([
      { id: "monthly", price: "€10", per: "a month", note: "Pay month by month and stop whenever you like." },
      { id: "semester", price: "€50", per: "every 6 months", note: "€8.33 a month, saves €10. One payment covers a whole semester." },
      { id: "yearly", price: "€90", per: "a year", note: "€7.50 a month, saves €30." },
    ]);
    expect(PLANS.map((plan) => plan.shortNote)).toEqual(["Stop whenever you like", "€8.33 a month, saves €10", "€7.50 a month, saves €30"]);
  });

  it("keep the amounts and the months they pay for as numbers in the shared file, and no payment link in the window", () => {
    expect(shared.currency).toBe("EUR");
    expect(shared.plans.map((plan) => [plan.amount, plan.months])).toEqual([
      [10, 1],
      [50, 6],
      [90, 12],
    ]);
    for (const plan of PLANS) expect(plan).not.toHaveProperty("link");
  });

  it("work the notes out again over each plan's months when a price changes", () => {
    const yearly = shared.plans[2].note;
    expect(noteFor(yearly, 120, 12, 15)).toBe("€10 a month, saves €60.");
    expect(noteFor(yearly, 100, 12, 12)).toBe("€8.33 a month, saves €44.");
    expect(noteFor(shared.plans[2].shortNote, 120, 12, 15)).toBe("€10 a month, saves €60");
    expect(noteFor(shared.plans[1].shortNote, 60, 6, 12)).toBe("€10 a month, saves €12");
    expect(noteFor("Stop whenever you like.", 10, 1, 10)).toBe("Stop whenever you like.");
  });

  it("write whole euros without cents and the rest with two decimals", () => {
    expect(formatPrice(10)).toBe("€10");
    expect(formatPrice(50 / 6)).toBe("€8.33");
    expect(formatPrice(7.5)).toBe("€7.50");
  });
});
