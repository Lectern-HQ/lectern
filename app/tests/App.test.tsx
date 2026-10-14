import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";

const { getName, getVersion } = vi.hoisted(() => ({
  getName: vi.fn<() => Promise<string>>(),
  getVersion: vi.fn<() => Promise<string>>(),
}));
vi.mock("@tauri-apps/api/app", () => ({ getName, getVersion }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("the welcome screen", () => {
  it("shows the name and version from the app", async () => {
    getName.mockResolvedValue("Lectern");
    getVersion.mockResolvedValue("0.1.0");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Lectern" })).toBeTruthy();
    expect(screen.getByText("Version 0.1.0")).toBeTruthy();
    expect(document.title).toBe("Lectern");
  });

  it("says so when opened in a plain browser instead of the app", async () => {
    getName.mockRejectedValue(new Error("no Tauri"));
    getVersion.mockRejectedValue(new Error("no Tauri"));
    render(<App />);
    expect(await screen.findByText("Preview outside the app")).toBeTruthy();
  });

  it("promises that everything stays on the computer", () => {
    getName.mockReturnValue(new Promise(() => {}));
    getVersion.mockReturnValue(new Promise(() => {}));
    render(<App />);
    expect(screen.getByText(/Everything stays on your computer/)).toBeTruthy();
  });
});
