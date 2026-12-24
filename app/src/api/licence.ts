/** The calls for the licence, its key and the Macs it is active on. */

import { invoke } from "@tauri-apps/api/core";

import { invokeStreaming } from "./streaming";

/** What a licence key was bought as (`Plan` in `licence/key.rs`). */
export type PlanId = "monthly" | "semester" | "yearly";

/** The saved key's plan (`PlanView` in `licence/mod.rs`). */
export interface PlanView {
  /** What it was bought as. */
  plan: PlanId;
  /** The buyer's email address. */
  email: string;
  /** The day it ends, `YYYY-MM-DD`. */
  expires: string;
  /** Whether it has ended. */
  ended: boolean;
}

/** A notice for the main screen near the end of a plan, or when this Mac could
 *  not be activated at start (`Notice` in `licence/mod.rs`). */
export type LicenceNotice = "notRenewed" | "connectToRenew" | "needsSupport" | "tooManyMacs" | "revoked";

/** The licence as Rust has it (`LicenceView` in `licence/mod.rs`). */
export interface LicenceView {
  /** Free lectures left. */
  freeLeft: number;
  /** Free lectures in all. */
  freeTotal: number;
  /** Whether a lecture may be transcribed now; Rust refuses a job otherwise. */
  mayTranscribe: boolean;
  /** Whether the free lectures could not be counted because the Keychain could not be read. */
  keychainUnreadable: boolean;
  /** The saved key's plan, or null without a key. */
  plan: PlanView | null;
  /** A notice for the main screen, or null. */
  notice: LicenceNotice | null;
}

/** A page Rust opens in the browser: a plan's payment page, where a plan is managed, or the
 *  website's download section. */
export type PlanPage = PlanId | "manage" | "download";

/** The licence as Rust has it. Asks nothing online. */
export function licenceStatus(): Promise<LicenceView> {
  return invoke<LicenceView>("licence_status");
}

/** Has Rust check `key` on this computer, activate it on this Mac online and save it. Rejects with the words to show. */
export function activateLicence(key: string): Promise<LicenceView> {
  return invoke<LicenceView>("activate_licence", { key });
}

/** A licence key a `lectern://` link opened, checked by Rust and waiting for the user's answer
 *  (`PendingView` in `links.rs`). The key itself stays in Rust. */
export interface LinkKey {
  /** Which link it is, passed back with the answer. */
  id: number;
  /** What the key was bought as. */
  plan: PlanId;
  /** The buyer's email address. */
  email: string;
  /** Whether a key for another licence is saved, which this one would replace. */
  replaces: boolean;
}

/** Calls `onLink` each time a link opens a key that checks out, so the window asks before it is
 *  activated; Rust holds a link that arrives during a job until it ends. Called once, at start. */
export function watchLicenceLinks(onLink: (key: LinkKey) => void): Promise<void> {
  return invokeStreaming<void, LinkKey>("watch_licence_links", {}, "onLink", onLink);
}

/** Has Rust activate the key link `id` opened, as a pasted key is activated. Rejects with the words to show. */
export function activateLink(id: number): Promise<LicenceView> {
  return invoke<LicenceView>("activate_link", { id });
}

/** Has Rust drop the key link `id` opened; nothing is saved. */
export function cancelLink(id: number): Promise<void> {
  return invoke("cancel_link", { id });
}

/** Has Rust remove the saved key and free this Mac. */
export function removeLicence(): Promise<LicenceView> {
  return invoke<LicenceView>("remove_licence");
}

/** One Mac the saved key is active on (`MacView` in `licence/macs.rs`). */
export interface MacRow {
  /** Its random machine id, passed back to free it. */
  machineId: string;
  /** The day the key was activated on it, `YYYY-MM-DD`. */
  activatedOn: string;
  /** Whether it is this Mac, which Remove key frees instead. */
  thisMac: boolean;
}

/** The Macs the saved key is active on (`MacsView` in `licence/macs.rs`). */
export interface MacsView {
  /** This Mac, then the others, newest first. */
  macs: MacRow[];
  /** How many Macs one key works on. */
  macsPerKey: number;
  /** How many more Macs may be freed from the list this year. */
  freesLeft: number;
  /** The day a free is possible again, `YYYY-MM-DD`; null while some are left. */
  nextFreeOn: string | null;
}

/** Has Rust ask the licence service which Macs the saved key is active on. Rejects with the words to show. */
export function licenceMacs(): Promise<MacsView> {
  return invoke<MacsView>("licence_macs");
}

/** Has Rust free the Mac `machineId`, another one the key is active on. Rejects with the words to show. */
export function freeMac(machineId: string): Promise<MacsView> {
  return invoke<MacsView>("free_mac", { machineId });
}

/** Has Rust renew the key if it is due, sending only its licence id.
 *  `onAsking` is called when Rust goes online to renew, and not when nothing is due. */
export function renewLicence(onAsking: () => void): Promise<LicenceView> {
  return invokeStreaming<LicenceView, null>("renew_licence", {}, "onAsking", onAsking);
}

/** Has Rust open `page` in the browser; the window never passes a link. */
export function openPlanPage(page: PlanPage): Promise<void> {
  return invoke("open_plan_page", { page });
}
