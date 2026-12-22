/**
 * What the fake Rust side answers, as plain data, in one place for the interface tests and
 * the end-to-end tests (`e2e/`). A test that needs another answer changes a copy.
 */

import type {
  BrowserChoice,
  BrowserLogin,
  GeneralSettings,
  HistoryRow,
  LicenceView,
  LinkCheck,
  MacsView,
  ModelStatus,
  PlanView,
  Transcript,
} from "../src/api/tauri";

/** A lecture's link, as the user pastes it. */
export const LINK = "https://mediaserver.unige.ch/play/311754";

/** `check_link` for a link Dia is logged in to. */
export const USABLE_LINK: LinkCheck = {
  kind: "usable",
  host: "mediaserver.unige.ch",
  browser: "Dia",
  unreadable: [],
  needsAccess: [],
};

/** `check_link` for a link no browser is logged in to. */
export const NO_LOGIN_LINK: LinkCheck = { ...USABLE_LINK, browser: null };

/** `check_link` for text that is no web address. */
export const NOT_A_LINK: LinkCheck = { kind: "unusable", problem: { kind: "notALink" } };

/** `model_status` once the speech models are installed. */
export const MODELS_INSTALLED: ModelStatus = { installed: true, downloadBytes: 0, totalBytes: 1_624_000_000, freeBytes: null };

/** `model_status` before the speech models are downloaded, with 50 GB free. */
export const MODELS_MISSING: ModelStatus = {
  installed: false,
  downloadBytes: 1_625_000_000,
  totalBytes: 1_625_000_000,
  freeBytes: 50_000_000_000,
};

/** `browsers` on the first run: nothing chosen yet, Safari the best guess. */
export const FIRST_RUN: BrowserChoice = {
  chosen: null,
  browsers: [
    { id: "dia", name: "Dia", keychain: true, fullDiskAccess: false, inside: false },
    { id: "safari", name: "Safari", keychain: false, fullDiskAccess: true, inside: false },
    { id: "chrome", name: "Google Chrome", keychain: true, fullDiskAccess: true, inside: false },
    { id: "firefox", name: "Firefox", keychain: false, fullDiskAccess: false, inside: false },
  ],
  guess: "safari",
};

/** `browsers` on a first run on Windows: no browser asks for anything, Edge the best guess. */
export const WINDOWS_FIRST_RUN: BrowserChoice = {
  chosen: null,
  browsers: [
    { id: "edge", name: "Microsoft Edge", keychain: false, fullDiskAccess: false, inside: true },
    { id: "chrome", name: "Google Chrome", keychain: false, fullDiskAccess: false, inside: true },
    { id: "firefox", name: "Firefox", keychain: false, fullDiskAccess: false, inside: false },
  ],
  guess: "edge",
};

/** Where Windows saves transcripts, shown whole as Rust sends it there. */
export const WINDOWS_FOLDER = "C:\\Users\\Camille Dupont-Rousseau\\Documents\\Lectern Transcripts";

/** `browsers` when Lectern finds no browser it can read. */
export const NO_BROWSERS: BrowserChoice = { chosen: null, browsers: [], guess: null };

/** `browser_login` as it is unless the user turned it on: no browser is looked at. */
export const BROWSER_LOGIN_OFF: BrowserLogin = { on: false, choice: null, noticeDue: false };

/** `browser_login` once turned on, with Arc chosen among the browsers Lectern can read. */
export const BROWSER_LOGIN_ON: BrowserLogin = {
  on: true,
  choice: {
    chosen: "arc",
    browsers: [
      { id: "arc", name: "Arc", keychain: true, fullDiskAccess: false, inside: false },
      { id: "safari", name: "Safari", keychain: false, fullDiskAccess: true, inside: false },
      { id: "firefox", name: "Firefox", keychain: false, fullDiskAccess: false, inside: false },
    ],
    guess: "arc",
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
    historyError: null,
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
  historyError: null,
  warnings: [],
};

