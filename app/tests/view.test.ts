import { describe, expect, it } from "vitest";

import { STEPS } from "../src/job/model";
import { downloaded, formatBytes, formatDuration } from "../src/job/units";
import { runningWords } from "../src/job/view";
import { viewAt, waitingView } from "./jobViews";

describe("the running lecture's words", () => {
  it("name each step as the design does, with the whole lecture's share", () => {
    const at = (...args: Parameters<typeof viewAt>) => {
      const { stage, progress, detail } = runningWords(viewAt(...args));
      return [stage, progress, detail];
    };
    expect(at("login")).toEqual(["Checking your login", "1%", undefined]);
    expect(at("download", { kind: "progress", done: 212e6, total: 466e6 })).toEqual(["Downloading", "9%", "212 MB of 466 MB"]);
    expect(at("audio", { kind: "progress", done: 2100, total: 6300 })).toEqual(["Preparing audio", "18%", undefined]);
    expect(at("silence")).toEqual(["Skipping silence and the break", "21%", undefined]);
    expect(at("transcribe", { kind: "findingSpeech" })).toEqual(["Transcribing", "22%, working out the time left", undefined]);
    expect(at("transcribe", { kind: "progress", done: 0.27, total: 1, minutesLeft: 6 })).toEqual([
      "Transcribing",
      "42%, about 6 min left",
      undefined,
    ]);
    expect(at("save")).toEqual(["Saving", "98%", undefined]);
  });

  it("start with the first step before Rust says that it runs", () => {
    expect(runningWords(waitingView())).toEqual({ share: 0, progress: "0%", stage: "Checking your login", detail: undefined });
  });

  it("say which browser the download waits for", () => {
    const { detail } = runningWords(viewAt("download", { kind: "waitingForLogin", browser: "Arc", seconds: 35 }));
    expect(detail).toBe("Waiting for Arc to save your new login, up to about 35 s");
  });

  it("show the downloaded size while the total is unknown, and never pass the step's end", () => {
    const { detail, progress } = runningWords(viewAt("download", { kind: "progress", done: 5e5, total: null }));
    expect([detail, progress]).toEqual(["500 kB", "2%"]);
    expect(runningWords(viewAt("download", { kind: "progress", done: 9, total: 3 })).progress).toBe("17%");
  });

  it("count each step as long as it usually takes, a hundred in all", () => {
    expect(STEPS.reduce((sum, { weight }) => sum + weight, 0)).toBe(100);
  });
});

describe("sizes and lengths", () => {
  it("format sizes in kB, MB and GB", () => {
    expect(formatBytes(2048)).toBe("2 kB");
    expect(formatBytes(466e6)).toBe("466 MB");
    expect(formatBytes(1.1e9)).toBe("1.1 GB");
    expect(formatBytes(182.4e9)).toBe("182 GB");
    expect(downloaded(212e6, null)).toBe("212 MB");
  });

  it("write a length of time in seconds under a minute, then in minutes", () => {
    expect(formatDuration(6)).toBe("6 s");
    expect(formatDuration(59.4)).toBe("59 s");
    expect(formatDuration(59.6)).toBe("1 min");
    expect(formatDuration(6300)).toBe("1h 45min");
  });
});
