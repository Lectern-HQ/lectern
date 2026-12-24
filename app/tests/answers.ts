/**
 * What the fake Rust side answers, as plain data, in one place for the interface tests and
 * the end-to-end tests (`e2e/`). A test that needs another answer changes a copy.
 */

import type {
  BrowserChoice,
  BrowserLogin,
  DoneLecture,
  GeneralSettings,
  HistoryRow,
  LicenceView,
  LinkCheck,
  LoginCase,
  MacsView,
  ModelStatus,
  PlanView,
  QueuedLecture,
  SkippedLecture,
  Transcript,
  UnreadFolder,
} from "../src/api/tauri";
import type { JobFailure } from "../src/job/failures";

/** A lecture's link, as the user pastes it. */
export const LINK = "https://mediaserver.unige.ch/play/311754";

/** `check_link` for a link whose site the user is signed in to inside the app, so a job starts at once. */
export const USABLE_LINK: LinkCheck = { kind: "usable", host: "mediaserver.unige.ch", login: { kind: "signedIn" } };

/** `check_link` for a link whose login case is `login`. */
export function linkWith(login: LoginCase): LinkCheck {
  return { kind: "usable", host: "mediaserver.unige.ch", login };
}

/** `check_link` before the first login inside the app. */
export const WILL_LOG_IN = linkWith({ kind: "willLogIn" });

/** `check_link` while Chrome's login is read and macOS may ask for its key. */
export const ASKS_FOR_KEY = linkWith({ kind: "browserFound", browser: "Google Chrome", asksForKey: true });

/** `check_link` for text that is no web address. */
export const NOT_A_LINK: LinkCheck = { kind: "unusable", problem: { kind: "notALink" } };

/** `model_status` once the speech models are installed. */
export const MODELS_INSTALLED: ModelStatus = {
  welcome: false,
  installed: true,
  downloadBytes: 0,
  partBytes: 0,
  totalBytes: 1_624_000_000,
  freeBytes: null,
  refusal: null,
};

/** `model_status` when the speech models are gone from a computer Lectern was used on, with
 *  50 GB free. */
export const MODELS_MISSING: ModelStatus = {
  welcome: false,
  installed: false,
  downloadBytes: 1_625_000_000,
  partBytes: 0,
  totalBytes: 1_625_000_000,
  freeBytes: 50_000_000_000,
  refusal: null,
};

/** `model_status` for someone who never used Lectern: the first run. */
export const MODELS_NEW: ModelStatus = { ...MODELS_MISSING, welcome: true };

/** `model_status` after a download that stopped at 640 MB. */
export const MODELS_BEGUN: ModelStatus = { ...MODELS_MISSING, downloadBytes: 985_000_000, partBytes: 640_000_000 };

/** `status`, asked on a computer whose processor cannot run the speech model. */
export function onOldProcessor(status: ModelStatus): ModelStatus {
  return { ...status, refusal: { kind: "processorTooOld" } };
}

/** What Lectern says on that computer, as a job does. */
export const OLD_PROCESSOR = {
  title: "This computer cannot transcribe",
  body: "Its processor is too old to run the speech model.",
};

/** Where Windows saves transcripts, shown whole as Rust sends it there. */
export const WINDOWS_FOLDER = "C:\\Users\\Camille Dupont-Rousseau\\Documents\\Lectern Transcripts";

/** The browsers when Lectern finds no browser it can read. */
export const NO_BROWSERS: BrowserChoice = { chosen: null, browsers: [] };

/** `browser_login` as it is unless the user turned it on: no browser is looked at. */
export const BROWSER_LOGIN_OFF: BrowserLogin = { on: false, choice: null, noticeDue: false };

/** `browser_login` once turned on, with Arc chosen among the browsers Lectern can read. */
export const BROWSER_LOGIN_ON: BrowserLogin = {
  on: true,
  choice: {
    chosen: "arc",
    browsers: [
      { id: "arc", name: "Arc", fullDiskAccess: false },
      { id: "safari", name: "Safari", fullDiskAccess: true },
      { id: "firefox", name: "Firefox", fullDiskAccess: false },
    ],
  },
  noticeDue: false,
};

/** `general_settings` before the user changed any. */
export const GENERAL: GeneralSettings = {
  language: null,
  outputFolder: "~/Documents/Lectern Transcripts",
  keepMedia: false,
};

/** `licence_status` without a key, 2 of the 3 free lectures left. */
export const NO_PLAN: LicenceView = {
  freeLeft: 2,
  freeTotal: 3,
  mayTranscribe: true,
  keychainUnreadable: false,
  plan: null,
  notice: null,
};

/** What Rust says when the key entered does not check out. */
export const NOT_VALID = "This key is not valid. Check that you copied all of it, then try again.";

/** What Rust says when the key entered is already active on 3 other Macs. */
export const TOO_MANY_MACS =
  "This key is already active on 3 computers. To use it here, open Lectern on one of them and remove the key in Settings, then try again.";

/** What Rust says when the key entered was revoked. */
export const KEY_REVOKED = "This key has been revoked, so it cannot be activated.";

/** What Rust says when the licence service could not be reached to activate a key. */
export const ACTIVATION_OFFLINE = "Activating a key needs the internet once. Check your connection, then try again.";

/** `licence_status` once the 3 free lectures are used, without a key. */
export const FREE_USED: LicenceView = { ...NO_PLAN, freeLeft: 0, mayTranscribe: false };

/** `licence_status` when the Keychain could not be read, so no free lecture can be counted. */
export const NO_KEYCHAIN: LicenceView = { ...FREE_USED, keychainUnreadable: true };

/** `licence_status` with all 3 free lectures left: before the first one, or once the user
 *  allowed access to the Keychain. */
export const ALL_FREE_LEFT: LicenceView = { ...NO_PLAN, freeLeft: 3 };

/** A key's plan as Rust sends it: Yearly until 19 March 2027, unless `fields` say otherwise. */
export function plan(fields: Partial<PlanView> = {}): PlanView {
  return { plan: "yearly", email: "sam@example.com", expires: "2027-03-19", ended: false, ...fields };
}

/** `licence_macs`: this Mac and one other, with 2 frees left this year. */
export const TWO_MACS: MacsView = {
  macs: [
    { machineId: "6f1c2a3b-8d4e-4f50-9a6b-7c8d9e0f1a21", activatedOn: "2026-11-06", thisMac: true },
    { machineId: "6f1c2a3b-8d4e-4f50-9a6b-7c8d9e0f1a22", activatedOn: "2026-09-27", thisMac: false },
  ],
  macsPerKey: 3,
  freesLeft: 2,
  nextFreeOn: null,
};

/** `free_mac` after freeing the other Mac of {@link TWO_MACS}. */
export const ONE_MAC: MacsView = { ...TWO_MACS, macs: TWO_MACS.macs.slice(0, 1), freesLeft: 1 };

/** What Rust says when the key freed as many Macs as it may this year. */
export const FREE_LIMIT =
  "No removals left this year. You can remove another on 6 November 2027. Until then, remove the key on the computer itself: that does not count.";

/** What Rust says when the licence service could not be reached for the key's Macs. */
export const MACS_OFFLINE = "They could not be loaded without the internet. Check your connection, then try again.";

/** `licence_status` after a Yearly plan ended on 19 March 2027, with the free lectures used. */
export const PLAN_ENDED: LicenceView = { ...FREE_USED, plan: plan({ ended: true }) };

/** `history_rows`: two transcripts, newest first. */
export const HISTORY_ROWS: HistoryRow[] = [
  { id: 2, title: "Macroeconomics II, Lecture 7", language: "en", date: "2026-10-13", duration: 6300 },
  { id: 1, title: "Droit des obligations, cours 5", language: "fr", date: "2026-10-02", duration: 7320 },
];

/** `history_rows`: `count` lectures, newest first, a few each week back from 22 December 2026. */
export function manyLectures(count: number): HistoryRow[] {
  const newest = Date.UTC(2026, 11, 22);
  return Array.from({ length: count }, (_, i) => ({
    id: count - i,
    title: `Macroeconomics II, lecture ${count - i}`,
    language: "en",
    date: new Date(newest - i * 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    duration: 5520,
  }));
}

/** `unread_folders` after the default folder was renamed, or is on a disk not connected. */
export const GONE_FOLDER: UnreadFolder = { folder: "~/Documents/Lectern Transcripts", refused: false };

/** `unread_folders` after the user said no when macOS asked for the Documents folder. */
export const REFUSED_FOLDER: UnreadFolder = { ...GONE_FOLDER, refused: true };

/** The transcript Rust sends back for `row`, one paragraph long. */
export function transcriptOf(row: HistoryRow): Transcript {
  return {
    title: row.title,
    language: row.language,
    silences: [],
    segments: [],
    fileName: `${row.date} ${row.title}.txt`,
    media: null,
    passages: [{ kind: "paragraph", start: 0, clock: "0:00:00", text: "Bonjour." }],
    text: `[0:00:00] ${row.title}\n`,
    date: row.date,
    duration: row.duration,
    folder: "~/Documents/Lectern Transcripts",
    historyId: row.id,
    warnings: [],
  };
}

/** A finished transcript with a break and three matches for "exchange rate". */
export const TRANSCRIPT: Transcript = {
  title: "Macroeconomics II, Lecture 7",
  language: "en",
  silences: [],
  segments: [],
  fileName: "a.txt",
  media: null,
  passages: [
    { kind: "paragraph", start: 2321, clock: "0:38:41", text: "The key addition is the exchange rate." },
    { kind: "break", label: "Break skipped, 17 min" },
    {
      kind: "paragraph",
      start: 3487,
      clock: "0:58:07",
      text: "A floating Exchange Rate absorbs the exchange rate shock.",
    },
  ],
  text: "[0:38:41] The key addition is the exchange rate.\n",
  date: "2026-10-13",
  duration: 6300,
  folder: "~/Documents/Lectern Transcripts",
  historyId: 7,
  warnings: [],
};

/** The waiting lecture `id`, with a token in its link that must never show. */
export function queued(id: number, link = `https://mediaserver.unige.ch/play/${id}?token=SECRET`): QueuedLecture {
  return { id, link, language: "en", teacherAllows: true };
}

/** The lecture `id` that did not work because of `failure`. */
export function skipped(id: number, failure: JobFailure = { kind: "protectedStream" }): SkippedLecture {
  return { ...queued(id), failure };
}

/** The lecture `id`, done, with its transcript's id in the user's lectures 100 more. */
export function doneLecture(id: number, title = `Lecture ${id}`): DoneLecture {
  return {
    id,
    page: `https://mediaserver.unige.ch/play/${id}`,
    title,
    folder: "~/Documents/Lectern",
    historyId: 100 + id,
    warnings: [],
  };
}
