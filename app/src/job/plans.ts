/**
 * The plans as the Plans screen and Settings show them, from `app/shared/plans.json`. Rust
 * reads the same file for the pages Buy and Manage open; the window never holds a link.
 */

import shared from "../../shared/plans.json";
import type { PlanId } from "../api/tauri";

/** One plan, as the Plans screen shows it. */
export interface PlanInfo {
  /** Its id, as Rust and the licence key name it. */
  readonly id: PlanId;
  /** Its name, for example `Yearly`. */
  readonly name: string;
  /** A word beside the name, such as `Best value`. */
  readonly badge?: string;
  /** Its price, for example `€100`. */
  readonly price: string;
  /** How often it is paid, for example `a year`. */
  readonly per: string;
  /** One line about it. */
  readonly note: string;
}

/** The plans, in the Plans screen's order. */
export const PLANS: readonly PlanInfo[] = shared.plans.map((plan) => ({ ...plan, id: plan.id as PlanId }));

/** Where buyers write about a payment or a key. */
export const SUPPORT_EMAIL: string = shared.support;

/** What the prices include, as the website says it. */
export const VAT_NOTE: string = shared.vatNote;

/** The name of plan `id`, for example `Yearly`. */
export function planName(id: PlanId): string {
  return PLANS.find((plan) => plan.id === id)?.name ?? id;
}
