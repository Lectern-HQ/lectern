/** What the end-to-end tests share: opening the app with Rust's answers, sending what Rust
 *  sends, reading what the window asked, and the checks every screen gets. The answers
 *  themselves are in `tests/answers.ts`. */

import { expect, type Page } from "@playwright/test";

import config from "../src-tauri/tauri.conf.json" with { type: "json" };
import type { DoneLecture, LinkKey, ModelProgress } from "../src/api/tauri";
import type { JobFailure } from "../src/job/failures";
import type { Measure } from "../src/job/view";
import { BROWSER_LOGIN_OFF, GENERAL, HISTORY_ROWS, LINK, MODELS_INSTALLED, NO_PLAN, TRANSCRIPT, queued, USABLE_LINK } from "../tests/answers";

/** The main window in `tauri.conf.json`. */
const [MAIN] = config.app.windows;

/** The window as it opens. */
export const WINDOW = { width: MAIN.width, height: MAIN.height };

/** The smallest the window can be made. */
export const SMALLEST = { width: MAIN.minWidth, height: MAIN.minHeight };

/** Rust's answers once the first run is done: Dia chosen, the models installed, no key. */
const READY: Record<string, unknown> = {
  platform: "macos",
  browser_login: BROWSER_LOGIN_OFF,
  model_status: MODELS_INSTALLED,
  general_settings: GENERAL,
  licence_status: NO_PLAN,
  history_rows: HISTORY_ROWS,
  unread_folders: [],
  open_history: TRANSCRIPT,
  site_logins: { site: "mediaserver.unige.ch", loggedIn: ["dia"] },
  check_update: { kind: "upToDate" },
  check_link: USABLE_LINK,
  watch_quit: null,
  watch_licence_links: null,
  cancel_link: null,
  quit_app: null,
};

/** What a channel argument becomes in the calls Rust gets: `__CHANNEL__:` and its id. */
export const CHANNEL = expect.stringMatching(/^__CHANNEL__:\d+$/);

/** The commands that run until the test ends them, unless a test answers them itself. */
const HELD = ["install_models", "install_update"];

/**
 * Opens the app, with Rust answering as `READY` does except for `answers`, and refusing the
 * commands in `refusals` with their reason. `renew_licence` answers as `licence_status`
 * unless given, as Rust does when nothing is due. The list of lectures starts empty but for
 * what `watch_queue` gives, and its commands change it (`tests/fakeQueue.ts`).
 */
export async function openApp(page: Page, answers: Record<string, unknown> = {}, refusals: Record<string, unknown> = {}) {
  const all = { ...READY, ...answers };
  const given = { renew_licence: all.licence_status, ...all };
  const held = HELD.filter((command) => !(command in answers) && !(command in refusals));
  await page.addInitScript(([values, waiting, refused]) => {
    window.answers = values;
    window.held = waiting;
    window.refusals = refused;
  }, [given, held, refusals] as const);
  await page.goto("/e2e/index.html");
}

/** Opens Settings from the home page's header, or Plans from Settings. */
export async function openPage(page: Page, name: "Settings" | "Plans") {
  if (name !== "Plans") return page.getByRole("banner").getByRole("button", { name }).click();
  await openPage(page, "Settings");
  await page.getByRole("button", { name: /^Add (licence key|a new key)$/ }).click();
}

/** Goes back from a page with the header's button, which names the page it leads to. */
export function goBack(page: Page, to = "Lectures") {
  return page.getByRole("banner").getByRole("button", { name: to }).click();
}

/** The tick that the teacher allows the download, under a link that is fine. */
export const teacher = (page: Page) => page.getByRole("checkbox", { name: "My teacher allows downloading this recording" });

/** The button that starts a job, or says what is missing first. */
export const transcribe = (page: Page) => page.getByRole("main").getByRole("button", { name: "Transcribe" });

/** Pastes the lecture link on the home page, ticks that the teacher allows it and presses Transcribe. */
export async function askToTranscribe(page: Page, link = LINK) {
  await page.getByLabel("Lecture link").fill(link);
  await teacher(page).check();
  await transcribe(page).click();
}

/** Stops the lecture that runs. */
export const stop = (page: Page) => page.getByRole("main").getByRole("button", { name: "Stop", exact: true });

/** Does `askToTranscribe`, then waits until the lecture runs. */
export async function startTranscribing(page: Page, link = LINK) {
  await askToTranscribe(page, link);
  await expect(stop(page)).toBeVisible();
}

/** Opens the app on `waiting` lectures a quit left, and goes on with them. */
export async function openList(page: Page, waiting: number, answers: Record<string, unknown> = {}) {
  await openApp(page, { watch_queue: { waiting: lectures(waiting), reopened: true }, ...answers });
  await page.getByRole("button", { name: "Go on" }).click();
  await expect(stop(page)).toBeVisible();
}

/** `count` waiting lectures, from number 1 on. */
export const lectures = (count: number) => Array.from({ length: count }, (_, i) => queued(i + 1));

/** Has Rust answer `command` with `value` from now on. */
export function answer(page: Page, command: string, value: unknown) {
  return page.evaluate(([name, given]) => void window.e2e.fake.handlers.set(name, () => given), [command, value] as const);
}

/** Has Rust refuse `command` with `reason` from now on. */
export function refuse(page: Page, command: string, reason: unknown) {
  return page.evaluate(
    ([name, given]) => void window.e2e.fake.handlers.set(name, () => Promise.reject(given)),
    [command, reason] as const,
  );
}

/** Has `command` run until `finish` or `fail` ends it. */
export function hold(page: Page, command: string) {
  return page.evaluate((name) => window.e2e.hold(name), command);
}

/** Ends the held `command` with `value`, as Rust does when it is done. */
export function finish(page: Page, command: string, value: unknown) {
  return page.evaluate(([name, given]) => window.e2e.finish(name, given), [command, value] as const);
}

/** Ends the held `command` with `reason`, as Rust does when it fails. */
export function fail(page: Page, command: string, reason: unknown) {
  return page.evaluate(([name, given]) => window.e2e.fail(name, given), [command, reason] as const);
}

/** Sends the running lecture's job, as Rust does after each change: every step before `step`
 *  done, and `step` with `measure` (`viewAt` in `tests/jobViews.ts`). */
export function sendJob(page: Page, step: string, measure?: Measure) {
  return page.evaluate(([id, given]) => window.e2e.list.sendJob(window.e2e.viewAt(id, given)), [step, measure] as const);
}

/** Has the running lecture done, with `made` in its transcript; the next one starts. */
export function finishLecture(page: Page, made: Partial<DoneLecture> = {}) {
  return page.evaluate((given) => window.e2e.list.finish(given), made);
}

/** A page that opened, with no recording that could be read on it. */
export const NOT_READABLE: JobFailure = {
  kind: "notFound",
  detail: "yt-dlp stopped: ERROR: [wikimedia.org] No_such_lecture_404404.ogg: Unable to extract video info",
  filesDeleted: true,
};

/** Has the running lecture skipped for a problem of its own; the next one starts. */
export function skipLecture(page: Page, failure: JobFailure) {
  return page.evaluate((given) => window.e2e.list.skip(given), failure);
}

/** Has the list stop before its first lecture for a problem all of them would have. */
export function pauseList(page: Page, failure: JobFailure) {
  return page.evaluate((given) => window.e2e.list.pause(given), failure);
}

/** Sends how far a download is (the speech model or an update), as Rust does while it runs. */
export function sendProgress(page: Page, progress: ModelProgress) {
  return page.evaluate((given) => window.e2e.fake.sendProgress(given), progress);
}

/** Sends the user's wish to quit (Cmd+Q), as Rust does. */
export function sendQuitRequest(page: Page) {
  return page.evaluate(() => window.e2e.fake.sendQuitRequest());
}

/** Says Rust goes online to renew the licence, as it does before asking the licence service. */
export function sendAsking(page: Page) {
  return page.evaluate(() => window.e2e.fake.sendAsking());
}

/** Sends `key` on the window's channel for keys a `lectern://` link opened, as Rust does. */
export function sendLink(page: Page, key: LinkKey) {
  return page.evaluate((k) => window.e2e.fake.sendLink(k), key);
}

/** The arguments of each call to `command` so far, in order. */
export function calls(page: Page, command: string): Promise<unknown[]> {
  return page.evaluate((name) => window.e2e.calls.filter(([c]) => c === name).map(([, args]) => args), command);
}

/** Waits until the window has called `command` with exactly `args` (as its last call). */
export async function expectCall(page: Page, command: string, args: unknown = {}) {
  await expect.poll(async () => (await calls(page, command)).at(-1)).toEqual(args);
}

/** What may hold more than it shows sideways: a field, whose text scrolls as it is typed. */
const MAY_CLIP = "input, textarea, select";

/** What opens over the page, so it has to be whole in the window. */
const OVER_PAGE = '[role="alertdialog"], [role="menu"], .toast';

/**
 * Fails if the window scrolls, if any element reaches past the window's sides, if a dialog, a
 * menu or a toast reaches past its top or bottom, or if any element hides part of what it holds
 * sideways (text cut with an ellipsis, a row wider than its box). Only areas inside the window
 * may scroll, and only down.
 */
export async function expectNothingCutOff(page: Page) {
  const cut = await page.evaluate(([allowed, overPage]) => {
    const root = document.documentElement;
    const elements = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().width > 1);
    const outside = elements.filter((el) => {
      const box = el.getBoundingClientRect();
      const tooTall = el.matches(overPage) && (box.top < -0.5 || box.bottom > window.innerHeight + 0.5);
      return tooTall || box.left < -0.5 || box.right > window.innerWidth + 0.5;
    });
    const clipped = elements.filter(
      (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible" && !el.matches(allowed),
    );
    const scrolls = root.scrollWidth > window.innerWidth || root.scrollHeight > window.innerHeight;
    return [...(scrolls ? ["the window scrolls"] : []), ...[...outside, ...clipped].map((el) => el.outerHTML.slice(0, 120))];
  }, [MAY_CLIP, OVER_PAGE] as const);
  expect(cut).toEqual([]);
}
