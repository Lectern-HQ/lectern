import { describe, expect, it } from "vitest";

import { STEPS } from "../src/job/model";
import { formatBytes, formatDuration, progressDetail } from "../src/job/units";
import { breakDetail, fromView } from "../src/job/view";
import { doneView, viewAt } from "./jobViews";

/** The step `id` of the job made from `view`. */
const stepOf = (view: ReturnType<typeof viewAt>, id: string) => fromView(view).steps.find((s) => s.id === id);

describe("the job state from Rust", () => {
  it("keeps Rust's states and words each measure as the design does", () => {
    const download = viewAt("download", "running", { kind: "progress", done: 233e6, total: 466e6 });
    expect(fromView(download).state).toBe("running");
    expect(stepOf(download, "login")).toEqual({ id: "login", state: "done" });
    expect(stepOf(download, "download")).toEqual({
      id: "download",
      state: "running",
      progress: 0.5,
      detail: "233 MB of 466 MB",
    });
    const audio = viewAt("audio", "running", { kind: "progress", done: 720, total: 6300 });
    expect(stepOf(audio, "audio")?.detail).toBe("12 of 105 min");
    const silence = viewAt("silence", "done", { kind: "break", minutes: 17 });
    expect(stepOf(silence, "silence")).toEqual({
      id: "silence",
      state: "done",
      progress: 1,
      detail: "Break skipped, 17 min",
    });
    const transcribe = viewAt("transcribe", "running", { kind: "progress", done: 0.62, total: 1 });
    expect(stepOf(transcribe, "transcribe")).toMatchObject({ progress: 0.62, detail: "62%" });
    const withTime = viewAt("transcribe", "running", { kind: "progress", done: 0.62, total: 1, minutesLeft: 2 });
    expect(stepOf(withTime, "transcribe")).toMatchObject({ detail: "62%", minutesLeft: 2 });
    expect(fromView(doneView()).state).toBe("done");
  });

  it("names the login the first step reads and keeps it once done", () => {
    const browser = { kind: "login", browser: "Dia", host: "mediaserver.unige.ch" } as const;
    expect(stepOf(viewAt("login", "running", browser), "login")?.detail).toBe("Dia, mediaserver.unige.ch");
    expect(stepOf(viewAt("login", "done", browser), "login")?.detail).toBe("Dia, mediaserver.unige.ch");
    const inside = { kind: "login", browser: null, host: "mediaserver.unige.ch", inside: true } as const;
    expect(stepOf(viewAt("login", "running", inside), "login")?.detail).toBe("Lectern login, mediaserver.unige.ch");
    expect(stepOf(viewAt("login", "done", inside), "login")?.detail).toBe("Lectern login, mediaserver.unige.ch");
  });

  it("says what a finished step counted and how long it took", () => {
    const finished = (step: string, done: number, total: number | null, tookSeconds: number) => {
      const view = viewAt(step, "done", { kind: "progress", done, total });
      const steps = view.steps.map((s) => (s.id === step ? { ...s, tookSeconds } : s));
      return stepOf({ ...view, steps }, step);
    };
    expect(finished("download", 1.1e9, 1.1e9, 38.4)).toMatchObject({ progress: 1, detail: "1.1 GB, 38 s" });
    expect(finished("download", 466e6, null, 72)?.detail).toBe("466 MB, 1 min");
    expect(finished("audio", 6300, 6300, 6.2)?.detail).toBe("Done in 6 s");
    expect(finished("transcribe", 1, 1, 250)?.detail).toBe("Done in 4 min");
    const failed = viewAt("download", "failed", { kind: "progress", done: 88e6, total: 1.1e9 });
    expect(stepOf(failed, "download")?.detail).toBe("88 MB of 1.1 GB");
  });

  it("says which browser the download waits for", () => {
    const waiting = viewAt("download", "running", { kind: "waitingForLogin", browser: "Arc", seconds: 35 });
    expect(stepOf(waiting, "download")).toEqual({
      id: "download",
      state: "running",
      detail: "Waiting for Arc to save your new login (up to about 35 s)",
    });
  });

  it("says the transcription is finding speech until its first percent, with no bar", () => {
    const finding = viewAt("transcribe", "running", { kind: "findingSpeech" });
    expect(stepOf(finding, "transcribe")).toEqual({ id: "transcribe", state: "running", detail: "Finding speech" });
    const stopped = viewAt("transcribe", "cancelled", { kind: "findingSpeech" });
    expect(stepOf(stopped, "transcribe")?.detail).toBe("Finding speech");
    const noSpeech = viewAt("transcribe", "done", { kind: "findingSpeech" });
    expect(stepOf(noSpeech, "transcribe")).toEqual({ id: "transcribe", state: "done" });
    const failed = viewAt("transcribe", "failed", { kind: "findingSpeech" });
    expect(stepOf(failed, "transcribe")).toEqual({ id: "transcribe", state: "failed" });
  });

  it("shows the downloaded size when the total is unknown, and clamps the bar", () => {
    const unknown = viewAt("download", "running", { kind: "progress", done: 5e5, total: null });
    expect(stepOf(unknown, "download")).toMatchObject({ progress: 0, detail: "500 kB" });
    const over = viewAt("download", "running", { kind: "progress", done: 9, total: 3 });
    expect(stepOf(over, "download")?.progress).toBe(1);
    const audio = viewAt("audio", "running", { kind: "progress", done: 10, total: null });
    expect(stepOf(audio, "audio")?.detail).toBeUndefined();
  });
});

describe("detail texts", () => {
  it("show the break the Rust side found, or say there is none", () => {
    expect(breakDetail(null)).toBe("No break found");
    expect(breakDetail(15)).toBe("Break skipped, 15 min");
  });

  it("format sizes in kB, MB and GB", () => {
    expect(formatBytes(2048)).toBe("2 kB");
    expect(formatBytes(466e6)).toBe("466 MB");
    expect(formatBytes(1.1e9)).toBe("1.1 GB");
    expect(formatBytes(182.4e9)).toBe("182 GB");
  });

  it("write a length of time in seconds under a minute, then in minutes", () => {
    expect(formatDuration(6)).toBe("6 s");
    expect(formatDuration(59.4)).toBe("59 s");
    expect(formatDuration(59.6)).toBe("1 min");
    expect(formatDuration(6300)).toBe("1h 45min");
  });

  it("follow each step's unit from the shared list", () => {
    expect(STEPS.map((s) => s.unit ?? "none")).toEqual(["none", "bytes", "seconds", "none", "share", "none"]);
    expect(progressDetail("bytes", 212e6, null)).toBe("212 MB");
    expect(progressDetail("seconds", 600, null)).toBeUndefined();
    expect(progressDetail("share", 0.5, null)).toBe("50%");
    expect(progressDetail(undefined, 1, 1)).toBeUndefined();
    expect(progressDetail(undefined, 1, 1, 5)).toBeUndefined();
  });
});
