# Testing

Lectern has three kinds of tests. `zsh scripts/check.sh` runs all of them.

| Kind | Where | Run with (in `app/`) |
|------|-------|----------------------|
| Rust | next to the code in `app/src-tauri/src` | `cargo test` (in `app/src-tauri`) |
| Interface, one screen at a time (Vitest, jsdom) | `app/tests/*.test.ts(x)` | `npm test`, or `npm run coverage` (fails below 90% of lines) |
| End-to-end, whole flows in a real browser (Playwright, Chromium; some in WebKit too) | `app/e2e/*.spec.ts` | `npm run e2e` |

Vitest reads only `app/tests`, and Playwright only `app/e2e`.

CI, [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), runs the Rust and interface tests on macOS and on Windows. It is started by hand, not on each push.

## End-to-end tests

They open the interface in headless Chromium and click through it the way a person does, at the size the window opens at (960 x 640) and at its smallest (720 x 420), both read from `app/src-tauri/tauri.conf.json`. Every test runs at both sizes (two projects in `app/playwright.config.ts`). A test tagged `@webkit` runs in WebKit too, the engine of the app's window on a Mac: tag one when it depends on what the engine does by itself, such as scrolling to what gets the focus. The Rust side is faked: the cargo tests cover it.

### Running them

```sh
cd app
npm run e2e                                  # all of them, at both sizes
npx playwright test e2e/lectures.spec.ts     # one file
npx playwright test -g "deletes only"        # tests whose name matches
npx playwright test --project 720x420        # one window size
npx playwright test --project webkit         # those in WebKit
npx playwright test --headed                 # watch it in a window
```

Playwright starts its own Vite server on port 1425, so it works while `npm run tauri dev` uses 1420. To test two copies of the repository at the same time, give one another port: `E2E_PORT=1431 npm run e2e`. It uses its Chromium headless shell and its WebKit. If Playwright says a browser is missing, run `npx playwright install chromium-headless-shell webkit` once. A failed test leaves what it saw in `app/test-results/` (ignored by git).

### How the Rust side is faked

- `app/e2e/index.html` loads `app/e2e/harness.ts`, which answers every command through Tauri's `mockIPC` and then starts the app (`src/main.tsx`) as it is.
- The fake itself is `app/tests/fakeRust.ts`. The interface tests use the same file through `app/tests/fakeTauri.ts`.
- The answers are plain data in `app/tests/answers.ts`, shared by both kinds of tests. Add an answer there once, never a second copy in a spec.
- `app/e2e/app.ts` holds what the specs share. `openApp(page, answers, refusals)` opens the app with Rust answering as after the first run (`READY`) except for the answers and refusals given. The other helpers do what Rust does while the app runs:

| Helper | What it does |
|--------|--------------|
| `answer`, `refuse` | change an answer, or make a command fail |
| `hold`, `finish`, `fail` | keep a command running until the test ends it. The two downloads are held from the start. |
| `startTranscribing`, `openList` | start one lecture from its link, or the lectures a quit left |
| `sendJob`, `finishLecture`, `skipLecture`, `pauseList` | the running lecture's state, and how it ends (`app/tests/fakeQueue.ts`, the list as Rust keeps it, which the interface tests use too) |
| `sendProgress`, `sendQuitRequest`, `sendAsking`, `sendLink` | send on a command's channel, as Rust does |
| `calls`, `expectCall` | the arguments the window passed to a command |
| `expectNothingCutOff` | fails if the window scrolls, if anything reaches past its sides, or if a dialog, a menu or a toast reaches past its top or bottom |

### Adding a test

1. Find the spec for the feature (one file per feature, such as `lectures.spec.ts`), or add a `<feature>.spec.ts` with a doc comment at the top.
2. Open the app with the answers the case needs. Give it data from `tests/answers.ts`, changed with a spread for the case at hand:

   ```ts
   test("says when no browser has a login for the site", async ({ page }) => {
     await openApp(page, { check_link: NO_LOGIN_LINK });
     await page.getByLabel("Lecture link").fill(LINK);
     await expect(page.getByText("No login for mediaserver.unige.ch")).toBeVisible();
     await expectNothingCutOff(page);
   });
   ```

3. Find elements by role and visible name (`getByRole`, `getByLabel`, `getByText`), the way a person or a screen reader finds them. Do not use CSS classes.
4. For each action that goes to Rust, check its arguments with `expectCall(page, "command", { ... })`. Call `expectNothingCutOff(page)` on each new screen or dialog.
5. Keep the code rules: a doc comment on every function and constant, no function over 50 lines or 5 arguments.
6. If a test finds a bug in the app, do not change the app to make it pass. Mark the test with `test.fail()` and a comment naming the bug, and open an issue.
