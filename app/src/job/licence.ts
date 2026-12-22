/**
 * What the window says about the licence Rust sends (`LicenceView`): plain words, no rules.
 * Rust decides whether a lecture may be transcribed, when a plan ends and which notice shows.
 */

import type { LicenceNotice, LicenceView, LinkKey, MacRow, MacsView, PlanView } from "../api/tauri";
import { failureMessage } from "./failures";
import { APP_NAME, phrase } from "./messages";
import { COMPUTERS_PER_KEY, planName, REMOVALS_PER_YEAR, SUPPORT_EMAIL } from "./plans";
import { onWindows } from "./platform";
import { formatDay } from "./units";

/** A title and the sentences under it. */
export interface Words {
  /** The first line: a notice's title in bold. */
  title: string;
  /** What it means and what to do. */
  body: string;
}

/** Where the licence's record is kept: the Keychain, or Windows Credential Manager (`licence/vault.rs`). */
function vaultName(): string {
  return onWindows() ? "Windows Credential Manager" : "the Keychain";
}

/** How to give access to the licence's record, beside a Try again button. Windows asks nothing. */
function keychainHint(): string {
  return onWindows() ? "Press Try again." : "Press Try again, then choose Always Allow when your Mac asks.";
}

/** What the home page says when Rust could not read the licence's record, where the free lectures are counted. */
export function keychainWords(): Words {
  return {
    title: `${APP_NAME} needs access to ${vaultName()}`,
    body: `It counts your free lectures there. ${keychainHint()}`,
  };
}

/** What Settings says instead of a count when Rust could not read the licence's record. */
function vaultNote(): string {
  return `${APP_NAME} keeps your licence and your free lectures in ${vaultName()}. ${keychainHint()}`;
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

/** The line under "Free lectures" in Settings: how many are left and what comes after them, or
 *  how to give access to the licence's record that counts them. */
export function freeNote(licence: LicenceView): string {
  if (licence.keychainUnreadable) return vaultNote();
  if (licence.freeLeft === 0) return `All ${licence.freeTotal} are used. ${APP_NAME} needs a plan now.`;
  return `${licence.freeLeft} of ${licence.freeTotal} left. After that, ${APP_NAME} needs a plan.`;
}

/** The line under a plan that ended on `day` in Settings: where the free lectures stand, or how
 *  to have them counted. */
function endedLine(licence: LicenceView, day: string): string {
  if (licence.keychainUnreadable) return `It ended on ${day}. ${vaultNote()}`;
  const left = licence.freeLeft === 0 ? `and all ${licence.freeTotal} are used` : `${licence.freeLeft} of ${licence.freeTotal} left`;
  return `It ended on ${day}. You are back on the free lectures, ${left}. Your transcripts stay yours.`;
}

/** The line under a plan's name in Settings. */
export function planLine(licence: LicenceView, plan: PlanView, renewing: boolean): string {
  const day = formatDay(plan.expires, true);
  if (plan.ended) return endedLine(licence, day);
  if (renewing) return `Renewing your plan quietly. Valid until ${day}.`;
  const line = licence.notice && noticeSays(licence.notice, plan, day).line;
  return line ?? `Renews automatically. Valid until ${day}.`;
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

/** What one notice from Rust says: on the main screen, and under the plan's name in
 *  Settings. A null line keeps the words for a plan that renews. */
interface NoticeSays {
  /** The main screen's notice. */
  notice: Words;
  /** The line under the plan's name in Settings. */
  line: string | null;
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
      };
    case "needsSupport":
      return {
        notice: {
          title: "Your plan could not be renewed",
          body: `Your ${name} plan stays active until ${day}. Write to ${SUPPORT_EMAIL} and we will put it right.`,
        },
        line: `Could not be renewed. Write to ${SUPPORT_EMAIL}. Valid until ${day}.`,
      };
    case "connectToRenew":
      return {
        notice: {
          title: `Go online once before ${day}`,
          body: `${APP_NAME} renews your ${name} plan quietly, and needs the internet once to do it. Until then everything works as usual.`,
        },
        line: null,
      };
    case "tooManyMacs":
      return {
        notice: {
          title: "This computer is not counted for your key",
          body: `Your key is already active on ${COMPUTERS_PER_KEY} computers. ${APP_NAME} keeps working here. To count this one, remove another under Your computers in Settings, then quit ${APP_NAME} and open it again.`,
        },
        line: null,
      };
    case "revoked":
      return {
        notice: {
          title: "Your key has been revoked",
          body: `${APP_NAME} could not activate it on this computer. Write to ${SUPPORT_EMAIL} if you think this is a mistake.`,
        },
        line: null,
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

/** `Activated 6 November 2026`, under each of the key's computers in Settings. */
export function activatedLine(computer: MacRow): string {
  return `Activated ${formatDay(computer.activatedOn, true)}`;
}

/** How many computers the key is active on, and how many more may be removed from Settings this
 *  year, or how to remove one without counting. */
export function computersLine(computers: MacsView): string {
  const inUse = `${computers.macs.length} of ${computers.macsPerKey} in use.`;
  if (computers.freesLeft > 0) return `${inUse} You can remove ${computers.freesLeft} more this year.`;
  const none = `${inUse} No removals left this year.`;
  if (!computers.nextFreeOn) return `${none} Remove the key on the computer itself instead: that does not count.`;
  return `${none} You can remove another on ${formatDay(computers.nextFreeOn, true)}. Until then, remove the key on the computer itself: that does not count.`;
}

/** What removing `computer` does, asked before Rust removes it. */
export function removeComputerBody(computer: MacRow): string {
  return `The computer activated on ${formatDay(computer.activatedOn, true)} stops counting, so your key can be used on another one. You can do this ${REMOVALS_PER_YEAR} times a year. ${APP_NAME} keeps working there until the key is removed on it.`;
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
