/**
 * What the window says about the licence Rust sends (`LicenceView`): plain words, no rules.
 * Rust decides whether a lecture may be transcribed, when a plan ends and which notice shows.
 */

import type { LicenceView, PlanView } from "../api/tauri";
import { failureMessage } from "./failures";
import { APP_NAME, phrase } from "./messages";
import { planName, SUPPORT_EMAIL } from "./plans";
import { formatDay } from "./units";

/** A title and the sentences under it. */
export interface Words {
  /** The first line: a banner's title in bold, or the line under a plan's name on Plans. */
  title: string;
  /** What it means and what to do. */
  body: string;
}

/** How to give access to the Keychain, beside a Try again button. */
export const KEYCHAIN_HINT = "Press Try again, then choose Always Allow when your Mac asks.";

/** What the window says when Rust could not read the Keychain, where the free lectures are counted. */
const NO_KEYCHAIN: Words = {
  title: `${APP_NAME} needs access to the Keychain`,
  body: `${APP_NAME} keeps your licence and your free lectures in your Mac's Keychain. ${KEYCHAIN_HINT}`,
};

/** Whether a plan covers lectures now: a saved key that has not ended. */
export function hasActivePlan(licence: LicenceView): boolean {
  return licence.plan !== null && !licence.plan.ended;
}

/** Whether `plan` renews, as Monthly and Yearly do, so it has a page to manage it on. */
export function renews(plan: PlanView): boolean {
  return plan.plan !== "lifetime";
}

/** `2 of 3 free lectures left`, once a free lecture was used and while no plan covers lectures. */
export function freeLine(licence: LicenceView): string | null {
  if (hasActivePlan(licence) || licence.keychainUnreadable || licence.freeLeft === licence.freeTotal) return null;
  return `${licence.freeLeft} of ${licence.freeTotal} free lectures left`;
}

/** Where the free lectures stand, as Settings and the Plans screen say it. */
export function freeSummary(licence: LicenceView): string {
  if (licence.keychainUnreadable) return `${APP_NAME} needs access to the Keychain to count your free lectures.`;
  if (licence.freeLeft === 0) return `Your ${licence.freeTotal} free lectures are used.`;
  return `${licence.freeLeft} of ${licence.freeTotal} free lectures left.`;
}

/** The sentences under the free lectures in Settings: what comes after them, or how to give
 *  access to the Keychain that counts them. */
export function freeNote(licence: LicenceView): string {
  if (licence.keychainUnreadable) return NO_KEYCHAIN.body;
  return `After the free lectures, ${APP_NAME} needs a plan. Your transcripts stay yours.`;
}

/** How many free lectures are left, as Settings shows it beside "Free lectures". */
export function freeCount(licence: LicenceView): string {
  if (licence.keychainUnreadable) return "Needs Keychain access";
  return `${licence.freeLeft} of ${licence.freeTotal} left`;
}

/** Where the free lectures stand once a plan ended, after `back on the free lectures`. */
function freeAfterPlan(licence: LicenceView): string {
  if (licence.keychainUnreadable) return `. ${freeSummary(licence)}`;
  if (licence.freeLeft === 0) return ", and they are used.";
  return `, and ${licence.freeLeft} of ${licence.freeTotal} are left.`;
}

/** The line under a plan's name in Settings. */
export function planLine(licence: LicenceView, plan: PlanView, renewing: boolean): string {
  if (plan.expires === null) return "Never expires";
  const day = formatDay(plan.expires, true);
  if (plan.ended) {
    return `Your plan ended on ${day}. ${APP_NAME} is back on the free lectures${freeAfterPlan(licence)} Your transcripts stay yours and stay open.`;
  }
  if (renewing) return `Renewing your plan quietly. Valid until ${day}.`;
  if (licence.notice === "notRenewed") return `Not renewed. Valid until ${day}.`;
  if (licence.notice === "needsSupport") return `Could not be renewed. Write to ${SUPPORT_EMAIL}. Valid until ${day}.`;
  return `Renews automatically. Valid until ${day}.`;
}

/** What the Plans screen says under an active plan's name: until when it is active, and
 *  how it goes on (renewed until stopped, or paid once). */
export function activePlanWords(plan: PlanView): Words {
  if (plan.expires === null) {
    return {
      title: "No end date.",
      body: `You paid once. You get every update for as long as we make ${APP_NAME}, and your version keeps working after that. There is nothing to renew.`,
    };
  }
  return {
    title: `Active until ${formatDay(plan.expires, true)}.`,
    body: `Your plan renews on its own, and ${APP_NAME} renews it quietly. You can stop it whenever you like and keep it until the end date.`,
  };
}

/** What the main screen says when Transcribe is pressed and no plan covers the lecture, or
 *  when Rust refused the job: the Keychain could not be read, the plan ended, or the free
 *  lectures are used. */
export function needsPlanWords(licence: LicenceView): Words {
  if (licence.keychainUnreadable) return NO_KEYCHAIN;
  const ended = licence.plan?.ended && licence.plan.expires;
  if (!ended) {
    // The same words as the banner for Rust's noPlan, from the shared list.
    return { title: `Your ${licence.freeTotal} free lectures are used`, body: failureMessage({ kind: "noPlan" }).body };
  }
  return {
    title: `Your plan ended on ${formatDay(ended, true)}`,
    body: `To transcribe this lecture, renew or buy a plan. ${phrase("keepsTranscripts")}`,
  };
}

/** The main screen's notice near the end of a Monthly or Yearly plan, if Rust sent one. */
export function noticeWords(licence: LicenceView): Words | null {
  const plan = licence.plan;
  if (!licence.notice || !plan?.expires) return null;
  const name = planName(plan.plan);
  const day = formatDay(plan.expires, true);
  if (licence.notice === "notRenewed") {
    return {
      title: "Your plan was not renewed",
      body: `Your ${name} plan stays active until ${day}. It was cancelled, or a payment failed. Questions about a payment? Write to ${SUPPORT_EMAIL}.`,
    };
  }
  if (licence.notice === "needsSupport") {
    return {
      title: "Your plan could not be renewed",
      body: `Your ${name} plan stays active until ${day}. The licence service could not renew it. Write to ${SUPPORT_EMAIL} and we will put it right.`,
    };
  }
  return {
    title: `Connect to the internet once before ${day}`,
    body: `${APP_NAME} renews your ${name} plan quietly, and it needs to go online once to do that. Until then everything works as usual.`,
  };
}
