/**
 * Every call the interface makes to the Rust side, in one place. The window never runs
 * programs or reads files (docs/decisions/0002-tools-run-from-rust.md).
 */

import { Channel, invoke } from "@tauri-apps/api/core";

import type { JobFailure } from "../job/failures";
import type { JobView, Silence } from "../job/view";
import type { LanguageCode } from "../job/languages";

/** Which login a job would use for a link (`LoginCase` in `app/src-tauri/src/steps/session.rs`).
 *  A login found means a cookie for the site exists, not that the site still accepts it. */
export type LoginCase =
  /** The user will log in inside the app. */
  | { kind: "willLogIn" }
  /** The app holds a login made inside it for the site. */
  | { kind: "signedIn" }
  | {
      /** The chosen browser has a login for the site. */
      kind: "browserFound";
      /** The browser's name. */
      browser: string;
      /** Whether macOS may ask first if the app may use the browser's key. A job reads the
       *  browser first even after a login made inside, so to spare the user that question,
       *  "Log in here" must call `useBrowserLogin(false)`, then `logInInside`. */
      asksForKey: boolean;
    }
  | {
      /** The chosen browser has no login for the site. */
      kind: "browserNotFound";
      /** The browser's name. */
      browser: string;
    }
  | {
      /** The chosen browser cannot be checked before the job reads it. */
      kind: "browserNotChecked";
      /** The browser's name. */
      browser: string;
      /** Whether macOS lets the app read it only with Full Disk Access. */
      needsAccess: boolean;
    };

/** Which login a job would use for a lecture's site. */
export interface LoginStatus {
  /** The lecture's site, for example `mediaserver.unige.ch`. */
  host: string;
  /** Which case it is. Rust always sends it; optional only until every screen reads it. */
  login?: LoginCase;
  /** The browser whose login a job would read, or null when none is. */
  browser: string | null;
  /** The chosen browser, if it could not be checked, apart from the reason below. */
  unreadable: string[];
  /** The chosen browser, if the app can check it only with Full Disk Access. */
  needsAccess: string[];
  /** Where a job uses the login made inside the app, whether it is still to be made (`offer`)
   *  or made (`signedIn`); absent where a browser is read. */
  inside?: "offer" | "signedIn";
}

/**
 * Whether a pasted link can be used, decided on the Rust side with the cookie library's
 * rules (`LinkCheck` in `app/src-tauri/src/steps/session.rs`); the window has none of its own.
 */
export type LinkCheck =
  | ({ kind: "usable" } & LoginStatus)
  | {
      kind: "unusable";
      /** Why, as a kind the window words. */
      problem: LinkProblem;
    };

/** Why a pasted link cannot be used (`LinkProblem` in `app/src-tauri/src/steps/session.rs`):
 *  text that is no web address, or an address the cookie library refuses, with its reason. */
export type LinkProblem =
  | { kind: "notALink" }
  | {
      kind: "refused";
      /** The library's reason, for example "only https links are accepted". */
      reason: string;
    };

/** One installed browser the user can choose. */
export interface BrowserOption {
  /** The stable id the choice is saved under, for example `dia`. */
  id: string;
  /** The name shown, for example `Google Chrome`. */
  name: string;
  /** Whether macOS asks for the browser's key in the Keychain at the first read. */
  keychain: boolean;
  /** Whether macOS protects the browser's data, so Lectern needs Full Disk Access. */
  fullDiskAccess: boolean;
  /** Whether the app never reads this browser's login (Chromium browsers on Windows). */
  inside: boolean;
}

/** The browser the user chose, and the installed browsers to choose from. */
export interface BrowserChoice {
  /** The chosen browser's id, or null when none was ever chosen. */
  chosen: string | null;
  /** The installed browsers, in the catalog's order. */
  browsers: BrowserOption[];
  /** The id to show selected: the default browser if installed, else the first. */
  guess: string | null;
}

/** Whether the app reads a browser's login instead of the one made inside it (`BrowserLogin`
 *  in `commands/browsers.rs`). */
export interface BrowserLogin {
  /** Whether it does; off unless the user turned it on. */
  on: boolean;
  /** The browsers it can read here and the chosen one, or null while it is off. Without any,
   *  the user still logs in inside the app. */
  choice: BrowserChoice | null;
  /** Whether to say, after an update, that the app no longer reads the user's browser, until
   *  they answer: OK is `useBrowserLogin(false)`, Keep using my browser `useBrowserLogin(true)`. */
  noticeDue: boolean;
}

/** The settings the Settings screen's General tab shows. */
export interface GeneralSettings {
  /** The default transcript language, or null if the user never chose one. */
  language: LanguageCode | null;
  /** Where transcripts are saved, as the user knows it (`~/Documents/...`). */
  outputFolder: string;
  /** Whether the downloaded recording is kept next to the transcript. */
  keepMedia: boolean;
}

/** The last lecture site and which browsers have a login for it (`SiteLogins` in Rust). */
export interface SiteLogins {
  /** The last lecture site's host name, or null before the first job. */
  site: string | null;
  /** The ids of the browsers with a login for it. */
  loggedIn: string[];
}

/** One piece of the transcript for reading (`Passage` in Rust). */
export type Passage =
  | {
      kind: "paragraph";
      /** Where it starts, in seconds. */
      start: number;
      /** `start` as the `.txt` writes it, for example `0:38:41`. */
      clock: string;
      /** What was said. */
      text: string;
    }
  | {
      kind: "break";
      /** "Break skipped, 17 min". */
      label: string;
    };

/** A finished job: what was transcribed and where it was saved. */
export interface Transcript {
  /** The lecture's title from the site. */
  title: string;
  /** The language it was transcribed in. */
  language: string;
  /** The long silences found, such as the break. */
  silences: Silence[];
  /** Each stretch of speech, with its start and end in seconds. */
  segments: { start: number; end: number; text: string }[];
  /** The saved `.txt` file's name; Rust keeps the paths. */
  fileName: string;
  /** The kept recording's file name, or null when recordings are not kept. */
  media: string | null;
  /** The transcript for reading: paragraphs and the break. */
  passages: Passage[];
  /** The `.txt` text, for Copy all. */
  text: string;
  /** The day of the job, `YYYY-MM-DD`. */
  date: string;
  /** How long the recording runs, in seconds. */
  duration: number;
  /** The folder they were saved in, as shown to the user (`~/Documents/...`). */
  folder: string;
  /** Its id in History, when it was made, which export and Show in Finder name it by. */
  historyId: number;
  /** Why History may not find a new transcript after the output folder changes, or null. Its files are saved either way. */
  historyError: string | null;
  /** What did not work after the files were saved, such as keeping the recording. The transcript is saved either way. */
  warnings: string[];
}

/** One transcript made before, as the History screen lists it (`Row` in `history.rs`). No path. */
export interface HistoryRow {
  /** Its id, to open or delete it. */
  id: number;
  /** The lecture's title. */
  title: string;
  /** The language code it was made in. */
  language: string;
  /** The day it was made, `YYYY-MM-DD`. */
  date: string;
  /** How long the recording runs, in seconds. */
  duration: number;
}

/** Whether the speech models are installed (`ModelStatus` in `commands/models.rs`). */
export interface ModelStatus {
  /** Whether to welcome the user before the download: the app was never used here. */
  welcome: boolean;
  /** Whether every model is in place. */
  installed: boolean;
  /** Bytes still to download; an interrupted download counts what it already has. */
  downloadBytes: number;
  /** Bytes an interrupted download left, which the next one goes on from. */
  partBytes: number;
  /** Bytes of all the models, installed or not. */
  totalBytes: number;
  /** Free space on the disk that holds the models, or null when the system does not say. */
  freeBytes: number | null;
}

/** How far a download is (the speech models or an update), in bytes. */
export interface ModelProgress {
  /** Bytes present so far. */
  done: number;
  /** Bytes in all. */
  total: number;
  /** About how many minutes the download has left, once Rust can tell. */
  minutesLeft: number | null;
}

/** Whether `link` can be used, and which login its job would use. Looks at a browser only while
 *  the user has the app read one, and then reads no cookie values. */
export function checkLink(link: string): Promise<LinkCheck> {
  return invoke<LinkCheck>("check_link", { link });
}

/** The browser the user chose and the installed browsers, with the best guess. No dialog. */
export function browsers(): Promise<BrowserChoice> {
  return invoke<BrowserChoice>("browsers");
}

/** Saves the browser the user chose, by its id, and returns the choice as Rust now has it. */
export function chooseBrowser(id: string): Promise<BrowserChoice> {
  return invoke<BrowserChoice>("choose_browser", { id });
}

/** Whether the app reads a browser's login, and which browser. No dialog; looks at no browser
 *  while it is off. */
export function browserLogin(): Promise<BrowserLogin> {
  return invoke<BrowserLogin>("browser_login");
}

/** Saves whether the app reads a browser's login, and returns the setting as Rust now has it.
 *  Also answers the notice after an update. */
export function useBrowserLogin(on: boolean): Promise<BrowserLogin> {
  return invoke<BrowserLogin>("use_browser_login", { on });
}

/** The default transcript language and the output folder. No dialog. */
export function generalSettings(): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("general_settings");
}

/** Saves `code` as the default transcript language, and returns the settings as Rust now has them. */
export function chooseLanguage(code: LanguageCode): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("choose_language", { code });
}

/** Saves whether the downloaded recording is kept, and returns the settings as Rust now has them. */
export function chooseKeepMedia(keep: boolean): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("choose_keep_media", { keep });
}

/**
 * Opens the lecture's site in a window of the app's own for the user to log in. Resolves once that window closes: true if the app now holds
 * a login for the site, so the job can run again.
 */
export function logInInside(link: string): Promise<boolean> {
  return invoke<boolean>("log_in_inside", { link });
}

/** How the login made inside the app stands before any link is pasted, where no browser is read. */
export interface InsideBefore {
  /** The last lecture site when the app holds a login for it, else null. */
  signedIn: string | null;
}

/** How the login inside stands before a link; null where a browser's login is read. */
export function loginBefore(): Promise<InsideBefore | null> {
  return invoke<InsideBefore | null>("login_before");
}

/** Forgets every login made inside the app. */
export function signOutInside(): Promise<void> {
  return invoke<void>("sign_out_inside");
}

/** A format a transcript can be exported in, from `app/shared/exports.json`. */
export type ExportFormat = string;

/**
 * Exports transcript `id` as `format`: Rust asks where with the system's save dialog, which
 * opens in Downloads. Resolves to where it went (`~/...`), or null if the user closed the dialog.
 */
export function exportTranscript(format: ExportFormat, id: number): Promise<string | null> {
  return invoke<string | null>("export_transcript", { format, id });
}

/** The transcripts made before, newest first; one whose files are gone is left out. */
export function historyRows(): Promise<HistoryRow[]> {
  return invoke<HistoryRow[]>("history_rows");
}

/** The transcript with `id`, read back by Rust. */
export function openHistory(id: number): Promise<Transcript> {
  return invoke<Transcript>("open_history", { id });
}

/** Deletes the transcript with `id` (its four files; a kept recording stays). Resolves to the rows left. */
export function deleteHistory(id: number): Promise<HistoryRow[]> {
  return invoke<HistoryRow[]>("delete_history", { id });
}

/** Shows transcript `id` selected in the Finder; Rust asks the system. Rejects with the reason. */
export function showTranscript(id: number): Promise<void> {
  return invoke("show_transcript", { id });
}

/** The last lecture site and the browsers with a login for it, none while the app reads no
 *  browser. Reads no cookie values, no dialog. */
export function siteLogins(): Promise<SiteLogins> {
  return invoke<SiteLogins>("site_logins");
}

/**
 * Has Rust ask the user for a folder for transcripts with the system's dialog, and save it
 * if Lectern can write there. Returns the settings as Rust now has them; rejects with the
 * reason a folder was refused.
 */
export function chooseOutputFolder(): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("choose_output_folder");
}

/** Runs a job; `onState` receives the job's whole state each time Rust changes it. Rejects with a failure. */
export function startJob(link: string, language: LanguageCode, onState: (view: JobView) => void): Promise<Transcript> {
  return invokeStreaming<Transcript, JobView>("start_job", { link, language }, "onEvent", onState);
}

/**
 * Calls `onRequest` each time the user wants to quit while work runs (Cmd+Q, or closing
 * the window on Windows), so the window can ask first. Called once, at start.
 */
export function watchQuit(onRequest: () => void): Promise<void> {
  return invokeStreaming<void, null>("watch_quit", {}, "onRequest", onRequest);
}

/** Quits the app; the quit stops the running work and removes its files. */
export function quitApp(): Promise<void> {
  return invoke("quit_app");
}

/** Stops the running job, if any. The job's promise then rejects. While the list of lectures
 *  runs, stops all of it; every lecture not done yet stays in the list. */
export function cancelJob(): Promise<void> {
  return invoke("cancel_job");
}

/** One lecture of the list (`Entry` in `queue/state.rs`). */
export interface QueuedLecture {
  /** Its number, to stop or remove it. */
  id: number;
  /** The lecture's link. It can hold a private token: show it, never log or save it. */
  link: string;
  /** The transcript's language. */
  language: LanguageCode;
  /** The user's answer, when it was added, that the teacher allows downloading it. */
  teacherAllows: boolean;
}

/** A lecture that was skipped, and why (`Skipped` in `queue/state.rs`). */
export interface SkippedLecture extends QueuedLecture {
  /** Why it did not work. */
  failure: JobFailure;
}

/** A lecture of the list whose transcript is saved (`Done` in `queue/state.rs`). */
export interface DoneLecture {
  /** Its number in the list. */
  id: number;
  /** The lecture's title from the site. */
  title: string;
  /** The transcript's id in History, to open it. */
  historyId: number;
  /** What did not work after the transcript was saved. */
  warnings: string[];
}

/** The whole list of lectures, as Rust sends it each time it changes (`QueueView` in `queue/state.rs`). */
export interface QueueView {
  /** Whether the list runs. */
  running: boolean;
  /** The lectures not done yet, in order; the one being transcribed is the first. */
  waiting: QueuedLecture[];
  /** The lecture being transcribed and its job's state, or null. */
  current: { id: number; job: JobView } | null;
  /** Why the list paused on its first lecture, or null: the user stopped it, or did not start it yet. */
  pausedBy: JobFailure | null;
  /** The lectures skipped since the app opened or the list was cleared. */
  didNotWork: SkippedLecture[];
  /** The lectures done since the app opened or the list was cleared. */
  done: DoneLecture[];
  /** Why the list saved on disk is not up to date, or null. */
  saveError: string | null;
}

/** Calls `onQueue` with the list of lectures now and each time it changes. Called once, at start. */
export function watchQueue(onQueue: (queue: QueueView) => void): Promise<void> {
  return invokeStreaming<void, QueueView>("watch_queue", {}, "onQueue", onQueue);
}

/** Adds a lecture at the end of the list and saves it. Starts nothing, but a list that runs goes
 *  on to it. Wait for each add before the next one: the order they arrive in is the order they
 *  run in. Rejects with the reason: an unusable link, no permission from the teacher, or a
 *  list that could not be saved. */
export function addToQueue(link: string, language: LanguageCode, teacherAllows: boolean): Promise<void> {
  return invoke("add_to_queue", { link, language, teacherAllows });
}

/** Removes lecture `id`, waiting or skipped, and its link. Rejects with the reason, also for the one being transcribed. */
export function removeFromQueue(id: number): Promise<void> {
  return invoke("remove_from_queue", { id });
}

/** Empties the list and deletes every link. Rejects with the reason, also while the list runs. */
export function clearQueue(): Promise<void> {
  return invoke("clear_queue");
}

/** Transcribes the list from its first lecture, also to go on after a pause. Resolves when it
 *  ends, pauses or is stopped (`watchQueue` says which); rejects with a failure if another job runs. */
export function startQueue(): Promise<void> {
  return invoke("start_queue");
}

/** Stops lecture `id` if it is the one being transcribed; it leaves the list and the rest go on.
 *  `cancelJob` stops the whole list. */
export function stopLecture(id: number): Promise<void> {
  return invoke("stop_lecture", { id });
}

/** Whether the speech models are installed, and the download's size if not. */
export function modelStatus(): Promise<ModelStatus> {
  return invoke<ModelStatus>("model_status");
}

/**
 * Downloads the missing speech models; `onProgress` receives the progress. Resolves to
 * Rust's new status; rejects with a failure. `cancelJob` stops it and keeps what was
 * downloaded, so the next call resumes.
 */
export function installModels(onProgress: (progress: ModelProgress) => void): Promise<ModelStatus> {
  return invokeStreaming<ModelStatus, ModelProgress>("install_models", {}, "onProgress", onProgress);
}

/**
 * Calls `command` with `args` plus a channel passed as `name`, whose messages go to
 * `onMessage` while the command runs.
 */
function invokeStreaming<T, M>(
  command: string,
  args: Record<string, unknown>,
  name: string,
  onMessage: (message: M) => void,
): Promise<T> {
  const channel = new Channel<M>();
  channel.onmessage = onMessage;
  return invoke<T>(command, { ...args, [name]: channel });
}

/** Why checking for or installing an update failed (`UpdateProblem` in `updates.rs`). */
export type UpdateProblem = "offline" | "cannotVerify" | "cannotReplace" | "other";

/** What Rust says about updates of the app (`UpdateStatus` in `updates.rs`). */
export type UpdateStatus =
  | { kind: "notSetUp" | "upToDate" }
  | {
      kind: "available";
      /** The newer version, for example `0.2.0`. */
      version: string;
    }
  | {
      kind: "failed";
      /** Why the check failed. */
      problem: UpdateProblem;
    };

/** Whether a newer version is published. Asks nothing online while updates are not set up. */
export function checkUpdate(): Promise<UpdateStatus> {
  return invoke<UpdateStatus>("check_update");
}

/** Has Rust download, check and install the newer version; `onProgress` receives the bytes so
 *  far. The app restarts when it is done; rejects with a failure. */
export function installUpdate(onProgress: (progress: ModelProgress) => void): Promise<void> {
  return invokeStreaming<void, ModelProgress>("install_update", {}, "onProgress", onProgress);
}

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
  /** The Macs, newest first. */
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

/** The system the app runs on, as Rust names it (`macos`, `windows`). */
export function platform(): Promise<string> {
  return invoke<string>("platform");
}

/** Has Rust open System Settings on Privacy & Security, Full Disk Access; the window never
 *  passes a link. Rejects with the reason when it cannot, for example on another system. */
export function openFullDiskAccessSettings(): Promise<void> {
  return invoke("open_full_disk_access_settings");
}
