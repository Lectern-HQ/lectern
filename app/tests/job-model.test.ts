import { describe, expect, it } from "vitest";

import { overallProgress, STEPS, waitingJob, withFailure, type Job } from "../src/job/model";
import { fromView } from "../src/job/view";
import { doneView, viewAt } from "./jobViews";

const LINK = "https://mediaserver.unige.ch/play/311754";

/** A job showing what Rust sent in `view`. */
const shown = (view: ReturnType<typeof viewAt>): Job => ({ ...waitingJob("j", LINK, "en"), ...fromView(view) });

describe("a job Rust has not sent a state for yet", () => {
  it("lists every step in order, all waiting", () => {
    const job = waitingJob("j", LINK, "en");
    expect(job.state).toBe("running");
    expect(job.source).toBe(LINK);
    expect(job.steps.map((s) => s.id)).toEqual(STEPS.map((s) => s.id));
    expect(job.steps.every((s) => s.state === "waiting")).toBe(true);
  });

  it("uses the step labels from the design", () => {
    expect(STEPS.map((s) => s.label)).toEqual([
      "Checking your login",
      "Downloading",
      "Preparing audio",
      "Skipping silence and the break",
      "Transcribing",
      "Saving",
    ]);
  });
});

describe("a failed command", () => {
  it("keeps the end Rust already sent, and adds why", () => {
    const failed = withFailure(shown(viewAt("download", "failed")), { kind: "diskFull" });
    expect(failed.state).toBe("failed");
    expect(failed.failure).toEqual({ kind: "diskFull" });
    expect(withFailure(shown(doneView()), { kind: "diskFull" }).state).toBe("done");
  });

  it("takes its state from the failure when Rust never ran the job", () => {
    const waiting = waitingJob("j", LINK, "en");
    expect(withFailure(waiting, { kind: "other", detail: "busy" }).state).toBe("failed");
    expect(withFailure(waiting, { kind: "cancelled" }).state).toBe("cancelled");
    expect(withFailure(waiting, { kind: "cancelled" }).steps).toBe(waiting.steps);
  });
});

describe("overall progress", () => {
  it("is weighted by how long each step usually takes", () => {
    expect(overallProgress(waitingJob("j", LINK, "en"))).toBe(0);
    expect(overallProgress(shown(viewAt("transcribe", "waiting")))).toBeCloseTo(0.22);
    const half = viewAt("transcribe", "running", { kind: "progress", done: 0.5, total: 1 });
    expect(overallProgress(shown(half))).toBeCloseTo(0.595);
    expect(overallProgress(shown(doneView()))).toBe(1);
  });
});
