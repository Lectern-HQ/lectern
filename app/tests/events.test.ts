import { describe, expect, it } from "vitest";

import { applyEvent, breakDetail, type JobEvent } from "../src/job/events";
import { STEPS } from "../src/job/model";
import { formatBytes, progressDetail } from "../src/job/units";
import { createJob, currentStep } from "../src/job/model";

const run = (events: JobEvent[]) =>
  events.reduce(applyEvent, createJob("j", "https://mediaserver.unige.ch/play/1", "en"));

describe("job events from the Rust side", () => {
  it("move the job through its steps with the detail lines of the design", () => {
    let job = run([
      { kind: "stepStarted", step: "login" },
      { kind: "stepDone", step: "login" },
      { kind: "stepStarted", step: "download" },
      { kind: "progress", step: "download", done: 233e6, total: 466e6 },
    ]);
    expect(currentStep(job)).toMatchObject({ id: "download", progress: 0.5, detail: "233 MB of 466 MB" });

    job = [
      { kind: "stepDone", step: "download" },
      { kind: "progress", step: "audio", done: 720, total: 6300 },
    ].reduce((j, e) => applyEvent(j, e as JobEvent), job);
    expect(currentStep(job)).toMatchObject({ id: "audio", detail: "12 of 105 min" });

    job = [
      { kind: "stepDone", step: "audio" },
      {
        kind: "silences",
        silences: [{ start: 0, end: 47.5 }, { start: 2321.2, end: 3370 }],
        breakMinutes: 17,
      },
      { kind: "stepDone", step: "silence" },
      { kind: "progress", step: "transcribe", done: 0.62, total: 1 },
    ].reduce((j, e) => applyEvent(j, e as JobEvent), job);
    expect(job.steps[3]).toEqual({ id: "silence", state: "done", detail: "Break skipped, 17 min" });
    expect(currentStep(job)).toMatchObject({ id: "transcribe", progress: 0.62, detail: "62%" });

    job = [
      { kind: "stepDone", step: "transcribe" },
      { kind: "stepStarted", step: "save" },
      { kind: "stepDone", step: "save" },
    ].reduce((j, e) => applyEvent(j, e as JobEvent), job);
    expect(job.state).toBe("done");
  });

  it("show the downloaded size when the total is unknown, and nothing extra elsewhere", () => {
    let job = run([{ kind: "stepDone", step: "login" }, { kind: "progress", step: "download", done: 5e5, total: null }]);
    expect(currentStep(job)).toMatchObject({ progress: 0, detail: "500 kB" });
    job = run([
      { kind: "stepDone", step: "login" },
      { kind: "stepDone", step: "download" },
      { kind: "progress", step: "audio", done: 10, total: null },
    ]);
    expect(currentStep(job)?.detail).toBeUndefined();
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
  });

  it("follow each step's unit from the shared list", () => {
    expect(STEPS.map((s) => s.unit ?? "none")).toEqual(["none", "bytes", "seconds", "none", "share", "none"]);
    expect(progressDetail("bytes", 212e6, null)).toBe("212 MB");
    expect(progressDetail("seconds", 600, null)).toBeUndefined();
    expect(progressDetail("share", 0.5, null)).toBe("50%");
    expect(progressDetail(undefined, 1, 1)).toBeUndefined();
  });
});
