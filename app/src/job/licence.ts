/**
 * What the window says about the licence Rust sends (`LicenceView`): plain words, no rules.
 * Rust decides whether a lecture may be transcribed, when a plan ends and which notice shows.
 */

import type { LicenceNotice, LicenceView, LinkKey, MacRow, MacsView, PlanView } from "../api/tauri";
import { failureMessage } from "./failures";
import { APP_NAME, phrase } from "./messages";
import { COMPUTERS_PER_KEY, planName, SUPPORT_EMAIL } from "./plans";
import { onWindows } from "./platform";
import { formatDay } from "./units";

/** A title and the sentences under it. */
export interface Words {
  /** The first line: a notice's title in bold, or the line under a plan's name on Plans. */
  title: string;
  /** What it means and what to do. */
  body: string;
}

/** Where the licence's record is kept: the Keychain, or Windows Credential Manager (`licence/vault.rs`). */
function vaultName(): string {
  return onWindows() ? "Windows Credential Manager" : "the Keychain";
}

/** How to give access to the licence's record, beside a Try again button. Windows asks nothing. */
export function keychainHint(): string {
  return onWindows() ? "Press Try again." : "Press Try again, then choose Always Allow when your Mac asks.";
}

/** What the home page says when Rust could not read the licence's record, where the free lectures are counted. */
export function keychainWords(): Words {
  return {
    title: `${APP_NAME} needs access to ${vaultName()}`,
    body: `It counts your free lectures there. ${keychainHint()}`,
  };
}

/** Whether a plan covers lectures now: a saved key that has not ended. */
export function hasActivePlan(licence: LicenceView): boolean {
  return licence.plan !== null && !licence.plan.ended;
}

/** Whether no lecture can be transcribed until the licence's record can be read. A plan goes on
 *  without it, as in Rust. Undefined while the licence is not known. */
export function needsVault(licence: LicenceView | null | undefined): boolean | undefined {
  return licence ? licence.keychainUnreadable && !licence.mayTranscribe : undefined;
}

/** `2 of 3 free lectures left`, once a free lecture was used and while no plan covers lectures. */
export function freeLine(licence: LicenceView): string | null {
  if (hasActivePlan(licence) || licence.keychainUnreadable || licence.freeLeft === licence.freeTotal) return null;
  return `${licence.freeLeft} of ${licence.freeTotal} free lectures left`;
}

/** `Your first 3 lectures are free.`, while that is still true for this user. */
export function freeWelcome(licence: LicenceView): string | null {
  const untouched = !hasActivePlan(licence) && !licence.keychainUnreadable && licence.freeLeft === licence.freeTotal;
  return untouched ? `Your first ${licence.freeTotal} lectures are free.` : null;
}

/** Where the free lectures stand, as Settings and the Plans screen say it. */
export function freeSummary(licence: LicenceView): string {
  if (licence.keychainUnreadable) return `${APP_NAME} needs access to ${vaultName()} to count your free lectures.`;
  if (licence.freeLeft === 0) return `Your ${licence.freeTotal} free lectures are used.`;
  return `${licence.freeLeft} of ${licence.freeTotal} free lectures left.`;
}

/** The sentences under the free lectures in Settings: what comes after them, or how to give
 *  access to the licence's record that counts them. */
export function freeNote(licence: LicenceView): string {
  if (licence.keychainUnreadable) {
    return `${APP_NAME} keeps your licence and your free lectures in ${vaultName()}. ${keychainHint()}`;
  }
  return `After the free lectures, ${APP_NAME} needs a plan. Your transcripts stay yours.`;
}

/** How many free lectures are left, as Settings shows it beside "Free lectures". */
export function freeCount(licence: LicenceView): string {
  if (licence.keychainUnreadable) return onWindows() ? "Needs Credential Manager access" : "Needs Keychain access";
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
  const day = formatDay(plan.expires, true);
  if (plan.ended) {
    return `Your plan ended on ${day}. ${APP_NAME} is back on the free lectures${freeAfterPlan(licence)} Your transcripts stay yours and stay open.`;
  }
  if (renewing) return `Renewing your plan quietly. Valid until ${day}.`;
  const line = licence.notice && noticeSays(licence.notice, plan, day).line;
  return line ?? `Renews automatically. Valid until ${day}.`;
}

/** What the Plans screen says under an active plan's name: until when it is active, and
 *  how it goes on (renewed until stopped, or not renewed as Rust's `notice` says). */
export function activePlanWords(plan: PlanView, notice: LicenceNotice | null): Words {
  const day = formatDay(plan.expires, true);
  return {
    title: `Active until ${day}.`,
    body:
      (notice && noticeSays(notice, plan, day).plan) ??
      `Your plan renews on its own, and ${APP_NAME} renews it quietly. You can stop it whenever you like and keep it until the end date.`,
  };
}

/** What the main screen says when Transcribe is pressed and no plan covers the lecture, or
 *  when Rust refused the job: the licence's record could not be read, the plan ended, or the free
 *  lectures are used. */
export function needsPlanWords(licence: LicenceView): Words {
  if (licence.keychainUnreadable) return keychainWords();
  const plan = licence.plan;
  if (!plan?.ended) {
    // The same words as the notice for Rust's noPlan, from the shared list.
    return { title: `Your ${licence.freeTotal} free lectures are used`, body: failureMessage({ kind: "noPlan" }).body };
  }
  return {
    title: `Your plan ended on ${formatDay(plan.expires, true)}`,
    body: `To transcribe this lecture, renew or buy a plan. ${phrase("keepsTranscripts")}`,
  };
}

/** What one notice from Rust says: on the main screen, under the plan's name in Settings, and
 *  on Your plan. A null line or plan keeps the words for a plan that renews. */
interface NoticeSays {
  /** The main screen's notice. */
  notice: Words;
  /** The line under the plan's name in Settings. */
  line: string | null;
  /** The sentence under the end date on Your plan. */
  plan: string | null;
}

/** Each notice's meaning in one place, for `plan` ending on `day`. */
function noticeSays(notice: LicenceNotice, plan: PlanView, day: string): NoticeSays {
  const name = planName(plan.plan);
  switch (notice) {
    case "notRenewed":
      return {
        notice: {
          title: "Your plan was not renewed",
          body: `Your ${name} plan stays active until ${day}. It was cancelled, or a payment failed. Questions about a payment? Write to ${SUPPORT_EMAIL}.`,
        },
        line: `Not renewed. Valid until ${day}.`,
        plan: "Your plan will not renew: it was cancelled, or a payment failed. It keeps working until the end date. To keep it, open Manage your plan.",
      };
    case "needsSupport":
      return {
        notice: {
          title: "Your plan could not be renewed",
          body: `Your ${name} plan stays active until ${day}. Write to ${SUPPORT_EMAIL} and we will put it right.`,
        },
        line: `Could not be renewed. Write to ${SUPPORT_EMAIL}. Valid until ${day}.`,
        plan: `${APP_NAME} could not renew your plan. It keeps working until the end date. Write to ${SUPPORT_EMAIL} and we will put it right.`,
      };
    case "connectToRenew":
      return {
        notice: {
          title: `Go online once before ${day}`,
          body: `${APP_NAME} renews your ${name} plan quietly, and needs the internet once to do it. Until then everything works as usual.`,
        },
        line: null,
        plan: null,
      };
    case "tooManyMacs":
      return {
        notice: {
          title: "This computer is not counted for your key",
          body: `Your key is already active on ${COMPUTERS_PER_KEY} computers. ${APP_NAME} keeps working here. To count this one, remove another under Your computers in Settings, then quit ${APP_NAME} and open it again.`,
        },
        line: null,
        plan: null,
      };
    case "revoked":
      return {
        notice: {
          title: "Your key has been revoked",
          body: `${APP_NAME} could not activate it on this computer. Write to ${SUPPORT_EMAIL} if you think this is a mistake.`,
        },
        line: null,
        plan: null,
      };
  }
}

/** The main screen's notice near the end of a plan, or when this computer could not
 *  be activated at start, if Rust sent one. */
export function noticeWords(licence: LicenceView): Words | null {
  const plan = licence.plan;
  if (!licence.notice || !plan) return null;
  return noticeSays(licence.notice, plan, formatDay(plan.expires, true)).notice;
}

/** `Your computers (2 of 3)`, the heading of the key's computers in Settings, once Rust sent them. */
export function macsTitle(macs: MacsView | undefined): string {
  return macs ? `Your computers (${macs.macs.length} of ${macs.macsPerKey})` : "Your computers";
}

/** One computer's line: `This computer, activated 6 November 2026` or `Activated 27 September 2026`. */
export function macLine(mac: MacRow): string {
  const day = formatDay(mac.activatedOn, true);
  return mac.thisMac ? `This computer, activated ${day}` : `Activated ${day}`;
}

/** How freeing a computer counts, under the key's computers. */
const REMOVING_FREES = "Removing the key on a computer frees it without counting.";

/** How many more computers may be freed from the list this year, and how to free one without counting. */
export function freesLine(macs: MacsView): string {
  const left = macs.freesLeft;
  if (left > 0) return `You can free ${left} more ${left === 1 ? "computer" : "computers"} this year. ${REMOVING_FREES}`;
  const next = macs.nextFreeOn ? ` You can free another on ${formatDay(macs.nextFreeOn, true)}.` : "";
  return `You cannot free more computers from here this year.${next} ${REMOVING_FREES}`;
}

/** What freeing `mac` does, asked before Rust frees it. */
export function freeMacBody(mac: MacRow): string {
  return `The computer activated on ${formatDay(mac.activatedOn, true)} stops counting, so the key can be activated on another. This uses one of this year's frees. ${APP_NAME} keeps working on that computer until the key is removed there.`;
}

/** Rust's words for a key it did not activate, and where to turn, as the key field and the main screen say it. */
export function refusalLine(refused: string): string {
  return `${refused} Paid and still stuck? Write to ${SUPPORT_EMAIL}.`;
}

/** What the question before activating a key from a `lectern://` link says under "Activate this licence?". */
export function linkQuestion(key: LinkKey): string {
  const replaces = key.replaces ? " It replaces the key saved on this computer." : "";
  return `A link opened ${APP_NAME} with a ${planName(key.plan)} licence for ${key.email}.${replaces} Activate it only if you bought it.`;
}

/** What the main screen says once the key from a link is active. */
export function linkActivatedWords(key: LinkKey): Words {
  return { title: "Licence activated", body: `Your ${planName(key.plan)} plan for ${key.email} is active on this computer.` };
}

/** What the main screen says when Rust did not activate the key from a link, with Rust's words. */
export function linkRefusedWords(refused: string): Words {
  return { title: "The licence was not activated", body: refusalLine(refused) };
}
