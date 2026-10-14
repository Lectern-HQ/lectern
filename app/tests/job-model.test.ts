import { describe, expect, it } from "vitest";

import {
  STEPS,
  JobError,
  cancelJob,
  completeStep,
  createJob,
  currentStep,
  failStep,
  overallProgress,
  reportProgress,
  startNext,
  type Job,
  type StepId,
} from "../src/job/model";

const LINK = "https://mediaserver.unige.ch/play/311754";

function newJob(id = "job-1"): Job {
  return createJob(id, LINK, "en");
}

function runThrough(job: Job, steps: StepId[]): Job {
  return steps.reduce(completeStep, job);
}

function states(job: Job): string[] {
  return job.steps.map((s) => `${s.id}:${s.state}`);
}

describe("a new job", () => {
  it("lists every step in order with the first one running", () => {
    const job = newJob();
    expect(job.state).toBe("running");
    expect(job.source).toBe(LINK);
    expect(job.steps.map((s) => s.id)).toEqual(STEPS.map((s) => s.id));
    expect(currentStep(job)?.id).toBe("login");
    expect(job.steps.slice(1).every((s) => s.state === "waiting")).toBe(true);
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

describe("steps", () => {
  it("run one after the other until the job is done", () => {
    let job = runThrough(newJob(), ["login", "download", "audio", "silence", "transcribe"]);
    expect(currentStep(job)?.id).toBe("save");
    expect(job.state).toBe("running");
    job = completeStep(job, "save");
    expect(job.state).toBe("done");
    expect(currentStep(job)).toBeUndefined();
    expect(job.steps.every((s) => s.state === "done")).toBe(true);
  });

  it("report progress and a detail line, clamped to 0 to 1", () => {
    let job = completeStep(newJob(), "login");
    job = reportProgress(job, "download", 0.5, "233 MB of 466 MB");
    expect(currentStep(job)).toEqual({
      id: "download",
      state: "running",
      progress: 0.5,
      detail: "233 MB of 466 MB",
    });
    expect(reportProgress(job, "download", 7).steps[1].progress).toBe(1);
    expect(reportProgress(job, "download", -1).steps[1].progress).toBe(0);
  });

  it("keep their detail line when done, but not their progress", () => {
    let job = completeStep(newJob(), "login");
    job = reportProgress(job, "download", 1, "466 MB");
    job = completeStep(job, "download");
    expect(job.steps[1]).toEqual({ id: "download", state: "done", detail: "466 MB" });
  });

  it("cannot be changed out of order", () => {
    const job = newJob();
    expect(() => completeStep(job, "download")).toThrow(JobError);
    expect(() => reportProgress(job, "transcribe", 0.1)).toThrow("step transcribe is not running");
    expect(() => failStep(job, "save", { kind: "diskFull" })).toThrow(JobError);
  });

  it("leave the original job unchanged", () => {
    const job = newJob();
    completeStep(job, "login");
    expect(currentStep(job)?.id).toBe("login");
  });
});

describe("a failed step", () => {
  it("stops the job with the reason and leaves later steps waiting", () => {
    let job = completeStep(newJob(), "login");
    job = failStep(job, "download", { kind: "sessionExpired", browser: "Dia" });
    expect(job.state).toBe("failed");
    expect(job.failure).toEqual({ kind: "sessionExpired", browser: "Dia" });
    expect(states(job)).toEqual([
      "login:done",
      "download:failed",
      "audio:waiting",
      "silence:waiting",
      "transcribe:waiting",
      "save:waiting",
    ]);
    expect(() => completeStep(job, "download")).toThrow("job job-1 is failed");
  });
});

describe("cancelling", () => {
  it("stops the running step and the job", () => {
    const job = cancelJob(completeStep(newJob(), "login"));
    expect(job.state).toBe("cancelled");
    expect(job.steps[1].state).toBe("cancelled");
    expect(job.steps[2].state).toBe("waiting");
  });

  it("does nothing to a job that already ended", () => {
    const done = runThrough(newJob(), STEPS.map((s) => s.id));
    expect(cancelJob(done)).toBe(done);
  });
});

describe("overall progress", () => {
  it("is weighted by how long each step usually takes", () => {
    let job = newJob();
    expect(overallProgress(job)).toBe(0);
    job = runThrough(job, ["login", "download", "audio", "silence"]);
    expect(overallProgress(job)).toBeCloseTo(0.22);
    job = reportProgress(job, "transcribe", 0.5);
    expect(overallProgress(job)).toBeCloseTo(0.595);
    job = runThrough(job, ["transcribe", "save"]);
    expect(overallProgress(job)).toBe(1);
  });
});

describe("one job at a time", () => {
  it("refuses a second job while one is running", () => {
    expect(() => startNext(newJob("a"), newJob("b"))).toThrow("job a is still running");
  });

  it("starts the next job when there is none or the last one ended", () => {
    const next = newJob("b");
    expect(startNext(undefined, next)).toBe(next);
    expect(startNext(cancelJob(newJob("a")), next)).toBe(next);
    expect(startNext(failStep(newJob("a"), "login", { kind: "other", detail: "x" }), next)).toBe(next);
  });
});
