import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { App } from "../src/App";
import { manyLectures, queued } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { viewAt } from "./jobViews";
import { answerLicence } from "./licenceFake";
import { queueView } from "./queueViews";

/** How often each part of the home page was drawn. */
const drawn = vi.hoisted(() => ({ lectures: 0, field: 0, next: 0, top: 0 }));

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** Stands in for the export `name` of a component's file: the same, counted as `part`. */
const counted = vi.hoisted(() => (file: Record<string, unknown>, name: string, part: keyof typeof drawn) => {
  const Real = file[name] as (props: object) => unknown;
  return {
    ...file,
    [name]: (props: object) => {
      drawn[part] += 1;
      return Real(props);
    },
  };
});

vi.mock("../src/components/LectureList", async (real) => counted(await real(), "LectureList", "lectures"));
vi.mock("../src/components/LinkField", async (real) => counted(await real(), "LinkField", "field"));
vi.mock("../src/components/QueueLists", async (real) => counted(await real(), "NextLectures", "next"));
vi.mock("../src/components/StatusTop", async (real) => counted(await real(), "StatusTop", "top"));

it("draws only the running lecture again for each of its measures, not the form or the lists", async () => {
  answerLicence();
  fake.handlers.set("history_rows", () => manyLectures(1));
  answerQueue(queueView({ waiting: [1, 2, 3].map((id) => queued(id)) }));
  render(<App />);
  await screen.findByRole("button", { name: "Macroeconomics II, lecture 1" });
  // The browser setting is asked in a timer, so it can answer after the lecture shows.
  await waitFor(() => expect(calls("browser_login")).toHaveLength(1));
  await act(() => Promise.allSettled(invoke.mock.results.map(({ value }) => value)));
  // Only now: `start_queue` is not answered before the list ends.
  fireEvent.click(screen.getByRole("button", { name: "Go on" }));
  const before = { ...drawn };
  for (let i = 1; i <= 100; i += 1) {
    act(() => list.sendJob(viewAt("transcribe", { kind: "progress", done: i / 100, total: 1, minutesLeft: 6 })));
  }
  expect(drawn).toEqual({ ...before, top: before.top + 100 });
});
