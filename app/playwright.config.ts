import { defineConfig } from "@playwright/test";

import { SMALLEST, WINDOW } from "./e2e/app";

/** Node's, whose types the project does not install. */
declare const process: { env: Record<string, string | undefined> };

/** Where the end-to-end tests' Vite server listens: not 1420, which `tauri dev` uses.
 *  `E2E_PORT` gives another, for two copies of the repository tested at the same time. */
const PORT = Number(process.env.E2E_PORT ?? 1425);

/**
 * The end-to-end tests (`e2e/*.spec.ts`): the interface in headless Chromium, served by
 * Vite, with the Rust side faked (`e2e/harness.ts`). Vitest runs `tests/` and never these.
 * Every test runs twice: at the size the window opens at, and at the smallest it can be.
 * Those tagged `@webkit` run in WebKit too, the engine of the app's window on a Mac.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  forbidOnly: true,
  reporter: "line",
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    ...[WINDOW, SMALLEST].map((viewport) => ({ name: `${viewport.width}x${viewport.height}`, use: { viewport } })),
    { name: "webkit", grep: /@webkit/, use: { viewport: WINDOW, browserName: "webkit" } },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/e2e/index.html`,
    reuseExistingServer: false,
  },
});
