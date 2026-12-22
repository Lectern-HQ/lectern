/**
 * The plans as the Plans screen and Settings show them, from `app/shared/plans.json`, whose
 * amounts and months the prices and the notes are worked out from. Rust reads the same file for
 * the pages Buy and Manage open; the window never holds a link. The website shows a copy.
 */

import shared from "../../shared/plans.json";
import type { PlanId } from "../api/tauri";
import { fill } from "./messages";

/** One plan, as the Plans screen shows it. */
export interface PlanInfo {
  /** Its id, as Rust and the licence key name it. */
  readonly id: PlanId;
  /** Its name, for example `Yearly`. */
  readonly name: string;
  /** Whether it is the best value, whose Buy is the main one. */
  readonly best: boolean;
  /** Its price, for example `€90`. */
  readonly price: string;
  /** How often it is paid, for example `a year`. */
  readonly per: string;
  /** A few words about it. */
  readonly note: string;
}

/** `amount` in the plans' currency, as the website writes it: `€10`, `€8.33`. */
export function formatPrice(amount: number): string {
  const digits = Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: shared.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

/** A plan's note with `{perMonth}` (its `amount` over the `months` it pays for) and `{saving}`
 *  (against paying `monthly` for those months) filled in, so the notes follow the prices. */
export function noteFor(note: string, amount: number, months: number, monthly: number): string {
  const fields: Readonly<Record<string, string>> = {
    perMonth: formatPrice(amount / months),
    saving: formatPrice(monthly * months - amount),
  };
  return fill(note, (field) => fields[field] ?? "");
}

/** The Monthly plan's amount, which the other notes compare with. */
function monthlyAmount(): number {
  const monthly = shared.plans.find((plan) => plan.id === "monthly");
  if (!monthly) throw new Error("app/shared/plans.json has no monthly plan");
  return monthly.amount;
}

/** The plans without their payment pages, the longest first as the Plans page lists them. */
export const PLANS: readonly PlanInfo[] = [...shared.plans].reverse().map((plan) => {
  const note = noteFor(plan.shortNote, plan.amount, plan.months, monthlyAmount());
  return {
    id: plan.id as PlanId,
    name: plan.name,
    best: "badge" in plan,
    price: formatPrice(plan.amount),
    per: plan.per,
    note: "badge" in plan ? `${note}. ${plan.badge}.` : note,
  };
});

/** How many other computers a key may remove from Settings in a year, as the licence service counts. */
export const REMOVALS_PER_YEAR: number = shared.licence.freesPerYear;

/** Where buyers write about a payment or a key. */
export const SUPPORT_EMAIL: string = shared.support;

/** How many computers one key works on. */
export const COMPUTERS_PER_KEY: number = shared.licence.macsPerKey;

/** What the prices include, as the website says it. */
export const VAT_NOTE: string = shared.vatNote;

/** The name of plan `id`, for example `Yearly`. */
export function planName(id: PlanId): string {
  return PLANS.find((plan) => plan.id === id)?.name ?? id;
}
