/**
 * What the window says about the licence Rust sends (`LicenceView`): plain words, no rules.
 * Rust decides whether a lecture may be transcribed, when a plan ends and which notice shows.
 */

import type { LicenceNotice, LicenceView, LinkKey, MacRow, MacsView, PlanView } from "../api/tauri";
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
  const line = licence.notice && noticeSays(licence.notice, plan, day).line;
  return line ?? `Renews automatically. Valid until ${day}.`;
}

/** What the Plans screen says under an active plan's name: until when it is active, and
 *  how it goes on (renewed until stopped, not renewed as Rust's `notice` says, or paid once). */
export function activePlanWords(plan: PlanView, notice: LicenceNotice | null): Words {
  if (plan.expires === null) {
    return {
      title: "No end date.",
      body: `You paid once. You get every update for as long as we make ${APP_NAME}, and your version keeps working after that. There is nothing to renew.`,
    };
  }
  const day = formatDay(plan.expires, true);
  return {
    title: `Active until ${day}.`,
    body:
      (notice && noticeSays(notice, plan, day).plan) ??
      `Your plan renews on its own, and ${APP_NAME} renews it quietly. You can stop it whenever you like and keep it until the end date.`,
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

/** What one notice from Rust says: on the main screen, under the plan's name in Settings, and
 *  on Your plan. A null line or plan keeps the words for a plan that renews. */
interface NoticeSays {
  /** The main screen's notice. */
  banner: Words;
  /** The line under the plan's name in Settings. */
  line: string | null;
  /** The sentence under the end date on Your plan. */
  plan: string | null;
}

/** Each notice's meaning in one place, for `plan` ending on `day` (empty for Lifetime). */
function noticeSays(notice: LicenceNotice, plan: PlanView, day: string): NoticeSays {
  const name = planName(plan.plan);
  switch (notice) {
    case "notRenewed":
      return {
        banner: {
          title: "Your plan was not renewed",
          body: `Your ${name} plan stays active until ${day}. It was cancelled, or a payment failed. Questions about a payment? Write to ${SUPPORT_EMAIL}.`,
        },
        line: `Not renewed. Valid until ${day}.`,
        plan: "Your plan will not renew: it was cancelled, or a payment failed. It keeps working until the end date. To keep it, open Manage your plan.",
      };
    case "needsSupport":
      return {
        banner: {
          title: "Your plan could not be renewed",
          body: `Your ${name} plan stays active until ${day}. The licence service could not renew it. Write to ${SUPPORT_EMAIL} and we will put it right.`,
        },
        line: `Could not be renewed. Write to ${SUPPORT_EMAIL}. Valid until ${day}.`,
        plan: `${APP_NAME} could not renew your plan. It keeps working until the end date. Write to ${SUPPORT_EMAIL} and we will put it right.`,
      };
    case "connectToRenew":
      return {
        banner: {
          title: `Connect to the internet once before ${day}`,
          body: `${APP_NAME} renews your ${name} plan quietly, and it needs to go online once to do that. Until then everything works as usual.`,
        },
        line: null,
        plan: null,
      };
    case "tooManyMacs":
      return {
        banner: {
          title: "This Mac is not counted for your key",
          body: `Your key is already active on all the Macs it covers. ${APP_NAME} keeps working here. To count this Mac, free one on Your Macs in Settings, Licence, or on the website, then quit ${APP_NAME} and open it again to activate this Mac.`,
        },
        line: null,
        plan: null,
      };
    case "revoked":
      return {
        banner: {
          title: "Your key has been revoked",
          body: `${APP_NAME} could not activate it on this Mac because the licence was revoked. Write to ${SUPPORT_EMAIL} if you think this is a mistake.`,
        },
        line: null,
        plan: null,
      };
  }
}

/** The main screen's notice near the end of a Monthly or Yearly plan, or when this Mac could not
 *  be activated at start, if Rust sent one. */
export function noticeWords(licence: LicenceView): Words | null {
  const plan = licence.plan;
  if (!licence.notice || !plan) return null;
  const day = plan.expires ? formatDay(plan.expires, true) : "";
  return noticeSays(licence.notice, plan, day).banner;
}

/** `Your Macs (2 of 3)`, the heading of the key's Macs in Settings, once Rust sent them. */
export function macsTitle(macs: MacsView | undefined): string {
  return macs ? `Your Macs (${macs.macs.length} of ${macs.macsPerKey})` : "Your Macs";
}

/** One Mac's line: `This Mac, activated 6 November 2026` or `Activated 27 September 2026`. */
export function macLine(mac: MacRow): string {
  const day = formatDay(mac.activatedOn, true);
  return mac.thisMac ? `This Mac, activated ${day}` : `Activated ${day}`;
}

/** How freeing a Mac counts, under the key's Macs. */
const REMOVING_FREES = "Removing the key on a Mac frees it without counting.";

/** How many more Macs may be freed from the list this year, and how to free one without counting. */
export function freesLine(macs: MacsView): string {
  const left = macs.freesLeft;
  if (left > 0) return `You can free ${left} more ${left === 1 ? "Mac" : "Macs"} this year. ${REMOVING_FREES}`;
  const next = macs.nextFreeOn ? ` You can free another on ${formatDay(macs.nextFreeOn, true)}.` : "";
  return `You cannot free more Macs from here this year.${next} ${REMOVING_FREES}`;
}

/** What freeing `mac` does, asked before Rust frees it. */
export function freeMacBody(mac: MacRow): string {
  return `The Mac activated on ${formatDay(mac.activatedOn, true)} stops counting, so the key can be activated on another. This uses one of this year's frees. ${APP_NAME} keeps working on that Mac until the key is removed there.`;
}

/** Rust's words for a key it did not activate, and where to turn, as the key field and the main screen say it. */
export function refusalLine(refused: string): string {
  return `${refused} Paid and still stuck? Write to ${SUPPORT_EMAIL}.`;
}

/** What the question before activating a key from a `lectern://` link says under "Activate this licence?". */
export function linkQuestion(key: LinkKey): string {
  const replaces = key.replaces ? " It replaces the key saved on this Mac." : "";
  return `A link opened ${APP_NAME} with a ${planName(key.plan)} licence for ${key.email}.${replaces} Activate it only if you bought it.`;
}

/** What the main screen says once the key from a link is active. */
export function linkActivatedWords(key: LinkKey): Words {
  return { title: "Licence activated", body: `Your ${planName(key.plan)} plan for ${key.email} is active on this Mac.` };
}

/** What the main screen says when Rust did not activate the key from a link, with Rust's words. */
export function linkRefusedWords(refused: string): Words {
  return { title: "The licence was not activated", body: refusalLine(refused) };
}
