import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addToQueue,
  clearQueue,
  removeFromQueue,
  startQueue,
  stopLecture,
  watchQueue,
  type QueueView,
} from "../src/api/tauri";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** A list paused on its one lecture, after another was skipped, as Rust sends it. */
const PAUSED: QueueView = {
  running: false,
  reopened: false,
  waiting: [{ id: 2, link: "https://a.ch/2", language: "fr", teacherAllows: true }],
  current: null,
  pausedBy: { kind: "noPlan" },
  didNotWork: [
    { id: 1, link: "https://a.ch/1", language: "en", teacherAllows: true, failure: { kind: "protectedStream" } },
  ],
  done: [],
  saveError: null,
};

afterEach(() => {
  fake.handlers.clear();
  invoke.mockClear();
});

describe("the list of lectures", () => {
  it("is sent to the window each time it changes", async () => {
    fake.handlers.set("watch_queue", () => undefined);
    const got: QueueView[] = [];
    await watchQueue((queue) => got.push(queue));
    fake.sendQueue(PAUSED);
    fake.sendQueue({ ...PAUSED, running: true, pausedBy: null });
    expect(got.map((queue) => queue.running)).toEqual([false, true]);
    expect(got[0]).toEqual(PAUSED);
  });

  it("is changed by commands that name a lecture by its number", async () => {
    for (const command of ["add_to_queue", "remove_from_queue", "clear_queue", "start_queue", "stop_lecture"]) {
      fake.handlers.set(command, () => undefined);
    }
    await addToQueue("https://a.ch/1", "fr", true);
    await startQueue();
    await stopLecture(1);
    await removeFromQueue(2);
    await clearQueue();
    expect(invoke.mock.calls).toEqual([
      ["add_to_queue", { link: "https://a.ch/1", language: "fr", teacherAllows: true }],
      ["start_queue"],
      ["stop_lecture", { id: 1 }],
      ["remove_from_queue", { id: 2 }],
      ["clear_queue"],
    ]);
  });

  it("rejects with Rust's reason", async () => {
    fake.handlers.set("clear_queue", () => Promise.reject("stop the list before clearing it"));
    await expect(clearQueue()).rejects.toBe("stop the list before clearing it");
  });
});
