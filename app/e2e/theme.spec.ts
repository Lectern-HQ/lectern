/** The main screens in light and in dark mode: the window follows the system, and the
 *  text keeps enough contrast against what it is drawn on. */

import { expect, test, type Page } from "@playwright/test";

import { LINK, MODELS_BEGUN, MODELS_NEW, NOT_A_LINK, onOldProcessor, REFUSED_FOLDER, WILL_LOG_IN } from "../tests/answers";
import {
  answer,
  askToTranscribe,
  expectNothingCutOff,
  finishLecture,
  goBack,
  NOT_READABLE,
  openApp,
  openPage,
  pauseList,
  sendJob,
  skipLecture,
  startTranscribing,
  stop,
  transcribe,
} from "./app";

/** The least contrast for text (WCAG AA for text under 18.66px bold or 24px). */
const MIN_CONTRAST = 4.5;

/** Each main screen: how to reach it from the main screen, and something it shows. */
const SCREENS: [name: string, open: (page: Page) => Promise<unknown>][] = [
  ["Transcribe", async () => undefined],
  ["Running", async (page) => {
    await startTranscribing(page);
    await sendJob(page, "transcribe", { kind: "progress", done: 0.27, total: 1, minutesLeft: 6 });
  }],
  ["Ready", async (page) => {
    await startTranscribing(page);
    await finishLecture(page, { warnings: ["the recording could not be kept"] });
  }],
  ["Problem", async (page) => {
    await startTranscribing(page);
    await pauseList(page, { kind: "diskFull" });
  }],
  ["List", async (page) => {
    await startTranscribing(page);
    await page.getByLabel("Another lecture link").fill(LINK);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await skipLecture(page, NOT_READABLE);
  }],
  ["Refused folder", async (page) => {
    await answer(page, "unread_folders", [REFUSED_FOLDER]);
    await openPage(page, "Settings");
    await goBack(page);
    await page.getByRole("alert").waitFor();
  }],
  ["Stop", async (page) => {
    await startTranscribing(page);
    await stop(page).click();
  }],
  ["Transcript", (page) => page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true }).click()],
  ["Link", (page) => page.getByLabel("Lecture link").fill(LINK)],
  ["Bad link", async (page) => {
    await answer(page, "check_link", NOT_A_LINK);
    await page.getByLabel("Lecture link").fill("lecture seven");
    await page.getByRole("alert").waitFor();
  }],
  ["Missing tick", async (page) => {
    await page.getByLabel("Lecture link").fill(LINK);
    await transcribe(page).click();
  }],
  ["Login", async (page) => {
    await answer(page, "check_link", WILL_LOG_IN);
    await askToTranscribe(page);
  }],
  ["Plans", (page) => openPage(page, "Plans")],
  ["Settings", (page) => openPage(page, "Settings")],
];

/** The text on screen whose contrast with its background is under `min`, as `ratio: text`. */
function lowContrast(page: Page, min: number) {
  return page.evaluate((least) => {
    // `rgb(r, g, b)` from 0 to 255, or `color(srgb r g b / a)` from 0 to 1 (from color-mix).
    const rgb = (color: string) => {
      const parts = (color.match(/[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
      return color.startsWith("color(") ? [...parts.slice(0, 3).map((part) => part * 255), parts[3] ?? 1] : parts;
    };
    const luminance = ([r, g, b]: number[]) => {
      const [lr, lg, lb] = [r, g, b].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const background = (el: Element | null): number[] => {
      for (let at = el; at; at = at.parentElement) {
        const [r, g, b, a = 1] = rgb(getComputedStyle(at).backgroundColor);
        if (a > 0.5) return [r, g, b];
      }
      return rgb(getComputedStyle(document.body).backgroundColor);
    };
    const texts = [...document.querySelectorAll("body *")].filter((el) =>
      [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) && el.checkVisibility(),
    );
    return texts.flatMap((el) => {
      const [fore, back] = [luminance(rgb(getComputedStyle(el).color)), luminance(background(el))];
      const ratio = (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
      return ratio < least ? [`${ratio.toFixed(2)}: ${el.textContent?.trim().slice(0, 60)}`] : [];
    });
  }, min);
}

/** How light the window's background is, from 0 (black) to 1 (white). */
function backgroundLightness(page: Page) {
  return page.evaluate(() => {
    const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    return (r + g + b) / 765;
  });
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    for (const [name, open] of SCREENS) {
      test(`draws ${name} with readable text`, async ({ page }) => {
        // Without the 0.12s colour transitions, the colours read are the ones that stay.
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openApp(page);
        await expect(page.getByLabel("Lecture link")).toBeVisible();
        await open(page);
        await expect(page.getByRole("heading").first()).toBeVisible();
        const lightness = await backgroundLightness(page);
        expect(scheme === "dark" ? lightness < 0.25 : lightness > 0.75).toBe(true);
        expect(await lowContrast(page, MIN_CONTRAST)).toEqual([]);
        await expectNothingCutOff(page);
      });
    }

    for (const [name, model_status] of [
      ["welcome", MODELS_NEW],
      ["paused download", MODELS_BEGUN],
      ["refused download", onOldProcessor(MODELS_NEW)],
    ] as const) {
      test(`draws the ${name} with readable text`, async ({ page }) => {
        await openApp(page, { model_status });
        await expect(page.getByRole("heading")).toBeVisible();
        expect(await lowContrast(page, MIN_CONTRAST)).toEqual([]);
      });
    }
  });
}
