import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TranscribeScreen } from "../src/screens/TranscribeScreen";
import { fake, fakePermissions, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const LINK = "https://video.uni.example/play/7";
const QUESTION = "Do you have your teacher's permission?";
const CONFIRM = "I have the teacher's permission to download this recording";
let onTranscribe: (link: string, language: string) => void;
let confirmed: Set<string>;

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("check_link", () => ({
    kind: "usable",
    host: "video.uni.example",
    browser: "Arc",
    unreadable: [],
    needsAccess: [],
  }));
  confirmed = fakePermissions();
  onTranscribe = vi.fn<(link: string, language: string) => void>();
  render(<TranscribeScreen onTranscribe={onTranscribe} />);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Types `link` and presses Transcribe. */
function transcribe(link = LINK) {
  fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: link } });
  fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
}

/** Types `link`, presses Transcribe and waits for the question. */
async function ask(link = LINK) {
  transcribe(link);
  return screen.findByRole("alertdialog", { name: QUESTION });
}

describe("the teacher's permission", () => {
  it("asks once for a site, names it and says how to tell", async () => {
    const question = await ask();
    expect(question.textContent).toContain("video.uni.example");
    expect(question.textContent).toContain("Download button");
    expect(question.textContent).toContain("once");
    expect(onTranscribe).not.toHaveBeenCalled();
  });

  it("remembers the confirmation for the site on the Rust side, then starts the job", async () => {
    await ask();
    fireEvent.click(screen.getByRole("button", { name: CONFIRM }));
    await waitFor(() => expect(onTranscribe).toHaveBeenCalledWith(LINK, "en"));
    expect(invoke).toHaveBeenCalledWith("confirm_downloads", { link: LINK });
    expect([...confirmed]).toEqual(["video.uni.example"]);
  });

  it("does not ask again for a site already confirmed", async () => {
    await ask();
    fireEvent.click(screen.getByRole("button", { name: CONFIRM }));
    await waitFor(() => expect(onTranscribe).toHaveBeenCalledTimes(1));
    transcribe("https://video.uni.example/play/8");
    await waitFor(() => expect(onTranscribe).toHaveBeenLastCalledWith("https://video.uni.example/play/8", "en"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("starts one job when Transcribe is pressed twice while Rust answers", async () => {
    confirmed.add("video.uni.example");
    transcribe();
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    await waitFor(() => expect(onTranscribe).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls.filter(([command]) => command === "download_permission")).toHaveLength(1);
  });

  it("asks again for another site", async () => {
    confirmed.add("video.uni.example");
    transcribe();
    await waitFor(() => expect(onTranscribe).toHaveBeenCalledTimes(1));
    await ask("https://other.uni.example/play/1");
  });

  it("starts the job and lets the Rust side say why when the site cannot be read", async () => {
    fake.handlers.set("download_permission", () => Promise.reject("the link has no valid host name"));
    transcribe();
    await waitFor(() => expect(onTranscribe).toHaveBeenCalledWith(LINK, "en"));
  });

  it("downloads nothing when it is not allowed, and says so until the link changes", async () => {
    await ask();
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    expect(onTranscribe).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalledWith("confirm_downloads", expect.anything());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("Downloads are turned off for this lecture")).toBeTruthy();
    expect(screen.getByText("Lectern did not download it.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: "https://video.uni.example/play/8" } });
    expect(screen.queryByText("Downloads are turned off for this lecture")).toBeNull();
  });

  it("keeps a refused link from being asked about again until it changes", async () => {
    await ask();
    expect(await screen.findByText("The link looks fine.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    const button = screen.getByRole("button", { name: "Transcribe" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.queryByText("The link looks fine.")).toBeNull();
    fireEvent.submit(screen.getByLabelText("Lecture link"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: "https://video.uni.example/play/8" } });
    expect(button.disabled).toBe(false);
    expect(onTranscribe).not.toHaveBeenCalled();
  });

  it("goes back to an empty link with Back to start", async () => {
    await ask();
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to start" }));
    expect((screen.getByLabelText("Lecture link") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("Downloads are turned off for this lecture")).toBeNull();
  });
});
