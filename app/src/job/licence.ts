/**
 * What the window says about the licence Rust sends (`LicenceView`): plain words, no rules.
 * Rust decides whether a lecture may be transcribed, when a plan ends and which notice shows.
 */

import type { LicenceView, PlanView } from "../api/tauri";
import { APP_NAME } from "./messages";
import { planName, SUPPORT_EMAIL } from "./plans";
import { formatDay } from "./units";

/** A title and the sentences under it. */
export interface Words {
  /** The first line, in bold. */
  title: string;
  /** What it means and what to do. */
  body: string;
}

/** Whether a plan covers lectures now: a saved key that has not ended. */
export function hasActivePlan(licence: LicenceView): boolean {
  return licence.plan !== null && !licence.plan.ended;
}

/** `2 of 3 free lectures left`, once a free lecture was used and while no plan covers lectures. */
export function freeLine(licence: LicenceView): string | null {
  if (hasActivePlan(licence) || licence.freeLeft === licence.freeTotal) return null;
  return `${licence.freeLeft} of ${licence.freeTotal} free lectures left`;
}

/** Where the free lectures stand, as Settings and the Plans screen say it. */
export function freeSummary(licence: LicenceView): string {
  if (licence.freeLeft === 0) return `Your ${licence.freeTotal} free lectures are used.`;
  return `${licence.freeLeft} of ${licence.freeTotal} free lectures left.`;
}

/** The line under a plan's name in Settings. */
export function planLine(licence: LicenceView, plan: PlanView, renewing: boolean): string {
  if (plan.expires === null) return "Never expires";
  const day = formatDay(plan.expires);
  if (plan.ended) {
    return `Your plan ended on ${day}. ${APP_NAME} is back on the free lectures: ${freeSummary(licence)} Your transcripts stay yours and stay open.`;
  }
  if (renewing) return `Renewing your plan quietly. Valid until ${day}.`;
  if (licence.notice === "notRenewed") return `Not renewed. Valid until ${day}.`;
  return `Renews automatically. Valid until ${day}.`;
}

/** What the main screen says when Transcribe is pressed and no plan covers the lecture. */
export function needsPlanWords(licence: LicenceView): Words {
  const ended = licence.plan?.ended && licence.plan.expires;
  return {
    title: ended ? `Your plan ended on ${formatDay(ended)}` : `Your ${licence.freeTotal} free lectures are used`,
    body: `To transcribe this lecture, ${ended ? "renew or buy" : "pick"} a plan. Everything you have already transcribed stays here, and you can open it any time.`,
  };
}

/** The main screen's notice near the end of a Monthly or Yearly plan, if Rust sent one. */
export function noticeWords(licence: LicenceView): Words | null {
  const plan = licence.plan;
  if (!licence.notice || !plan?.expires) return null;
  const name = planName(plan.plan);
  const day = formatDay(plan.expires);
  if (licence.notice === "notRenewed") {
    return {
      title: "Your plan was not renewed",
      body: `Your ${name} plan stays active until ${day}. It was cancelled, or a payment failed. Questions about a payment? Write to ${SUPPORT_EMAIL}.`,
    };
  }
  return {
    title: `Connect to the internet once before ${day}`,
    body: `${APP_NAME} renews your ${name} plan quietly, and it needs to go online once to do that. Until then everything works as usual.`,
  };
}
