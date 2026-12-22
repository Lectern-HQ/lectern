import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { OpenAccessSettings } from "../../src/components/OpenAccessSettings";
import { calls, fake } from "../fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("../fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

afterEach(cleanup);

it("says so in a short line when System Settings cannot be opened", async () => {
  fake.handlers.set("open_full_disk_access_settings", () => {
    throw "System Settings can be opened only on macOS";
  });
  render(<OpenAccessSettings />);
  fireEvent.click(screen.getByRole("button", { name: "Open System Settings" }));
  expect((await screen.findByRole("status")).textContent).toBe(
    "System Settings did not open. Open it from the Apple menu, then follow the steps above.",
  );
  expect(calls("open_full_disk_access_settings")).toHaveLength(1);
});
