/** A transcription from the first step to the transcript, as Rust sends its states. */

import { expect, test, type Page } from "@playwright/test";

import type { Measure } from "../src/job/view";
import { queued } from "../tests/answers";
import { expectNothingCutOff, finishLecture, goBack, openApp, openList, sendJob, startTranscribing } from "./app";

/** Each step as Rust sends it while it runs, with the percent and the words the page shows. */
const STAGES: [step: string, measure: Measure | undefined, strong: string, line: string][] = [
  ["login", { kind: "login", browser: "Dia", host: "mediaserver.unige.ch" }, "1%", "Checking your login"],
  [
    "login",
    { kind: "waitingForLogin", browser: "Firefox", seconds: 120 },
    "1%",
    "Checking your login, waiting for Firefox to save your new login, up to about 120 s.",
  ],
  ["download", { kind: "progress", done: 212e6, total: 466e6 }, "9%", "Downloading, 212 MB of 466 MB."],
  ["audio", { kind: "progress", done: 2100, total: 6300 }, "18%", "Preparing audio"],
  ["silence", { kind: "break", minutes: 17 }, "21%", "Skipping silence and the break"],
  ["transcribe", { kind: "findingSpeech" }, "22%, working out the time left", "Transcribing."],
  ["transcribe", { kind: "progress", done: 0.27, total: 1, minutesLeft: 6 }, "42%, about 6 min left", "Transcribing."],
  ["save", undefined, "98%", "Saving"],
];

test("shows each step from the start to the transcript", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  const top = page.locator(".status-top");
  for (const [step, measure, strong, line] of STAGES) {
    await sendJob(page, step, measure);
    await expect(top).toContainText(strong);
    await expect(top).toContainText(line);
    await expect(top).toContainText("Your computer stays awake, and you can keep using it.");
    await expectNothingCutOff(page);
  }
  await expect(page.getByLabel("Another lecture link")).toBeVisible();

  await finishLecture(page, { title: "Macroeconomics II, Lecture 7", historyId: 7 });
  await expect(page.locator(".status-top").getByText("Your transcript is ready")).toBeVisible();
  await expect(page.getByText("Saved in Documents/Lectern as text and subtitles.")).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Read it" }).click();
  await expect(page.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeVisible();
  await expect(page.getByText("The key addition is the exchange rate.")).toBeVisible();
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toHaveValue("");
});

test("says what did not work after the files were saved", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await finishLecture(page, { warnings: ["the recording could not be kept: the disk is full"] });
  await expect(page.getByRole("alert")).toHaveText("The recording could not be kept: the disk is full.");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Transcribe another" }).click();
  await expect(page.getByLabel("Lecture link")).toBeFocused();
});

/** A lecture's name too long for two lines. */
const VERY_LONG = "Introduction to macroeconomics II: exchange rates and capital flows. ".repeat(6).trim();

/** Lectures' names, with the lines each takes and whether its end is cut. */
const NAMES: [kind: string, name: string, lines: number, isCut: boolean][] = [
  ["a short name", "Macroeconomics II, week 12", 1, false],
  ["a long name", "Introduction to macroeconomics II, week 12: exchange rates and capital flows", 2, false],
  ["a very long name", VERY_LONG, 2, true],
  ["one long word", "Donaudampfschifffahrtsgesellschaft".repeat(8), 2, true],
];

/** Sends the running lecture's job as `sendJob` does, the lecture being `title`. */
function sendNamed(page: Page, title: string, step: string, measure?: Measure) {
  return page.evaluate(
    ([name, id, given]) => window.e2e.list.sendJob({ ...window.e2e.viewAt(id, given), title: name }),
    [title, step, measure] as const,
  );
}

/** Where each thing on the page starts and how high it is: the lecture's top and all under it. */
function places(page: Page) {
  return page.locator(".status-top > *, .home-status ~ *").evaluateAll((all) =>
    all.map((el) => {
      const { top, height } = el.getBoundingClientRect();
      return `${el.className}: ${height} from ${top}`;
    }),
  );
}

/** The lines `el` shows, and whether it hides some of its text. */
function shownLines(el: Element) {
  const line = parseFloat(getComputedStyle(el).lineHeight);
  return { lines: Math.round(el.clientHeight / line), isCut: el.scrollHeight > el.clientHeight + 1 };
}

for (const [kind, name, lines, isCut] of NAMES) {
  test(`keeps the page still under ${kind} while the numbers and the words change`, async ({ page }) => {
    await openList(page, 3);
    await sendNamed(page, name, "login");
    const title = page.getByRole("heading", { level: 1, name });
    expect(await title.evaluate(shownLines)).toEqual({ lines, isCut });
    await expect(title).toHaveAttribute("title", name);
    const [heading, bar] = [await title.boundingBox(), await page.getByRole("progressbar").boundingBox()];
    expect([bar?.x, bar?.width]).toEqual([heading?.x, 640]);
    const before = await places(page);
    for (const [step, measure, strong] of STAGES) {
      await sendNamed(page, name, step, measure);
      await expect(page.locator(".status-top")).toContainText(strong);
      expect(await places(page)).toEqual(before);
    }
    await expectNothingCutOff(page);
  });
}

test("keeps a long link on one line, cut with an ellipsis", async ({ page }) => {
  const path = "/course/macroeconomics-2/lectures/week-12-exchange-rates-and-capital-flows".repeat(4);
  await openList(page, 1, { watch_queue: { waiting: [queued(1, `https://mediaserver.unige.ch${path}?token=SECRET`)], reopened: true } });
  const link = page.locator(".status-link");
  await expect(link).toHaveAttribute("title", `mediaserver.unige.ch${path}`);
  expect((await link.evaluate(shownLines)).lines).toBe(1);
  expect(await link.evaluate((el) => [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow])).toEqual([true, "ellipsis"]);
  expect(await page.evaluate(() => document.querySelector(".app")!.scrollWidth <= window.innerWidth)).toBe(true);
});

test("shows a finished lecture's name plain, without a bar, a very long one still in two lines", async ({ page }) => {
  const title = page.getByRole("heading", { level: 1 });
  await openApp(page);
  await startTranscribing(page);
  await finishLecture(page, { title: VERY_LONG });
  expect(await title.evaluate(shownLines)).toEqual({ lines: 2, isCut: true });
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText("Your transcript is ready", { exact: true })).toBeVisible();
});

test("fills the bar at once when the user asked for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page);
  await startTranscribing(page);
  await sendJob(page, "transcribe", { kind: "progress", done: 0.5, total: 1 });
  const moving = await page.locator(".status-top").evaluate((top) => top.getAnimations({ subtree: true }).length);
  expect(moving).toBe(0);
});
