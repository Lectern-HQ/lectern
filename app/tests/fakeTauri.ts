/** A stand-in for the Rust side, for tests: records calls and lets a test send job events. */

import { vi } from "vitest";

import type { ModelProgress } from "../src/api/tauri";
import type { JobEvent } from "../src/job/events";

type Handler = (args: Record<string, unknown>) => unknown;

export const fake = {
  handlers: new Map<string, Handler>(),
  sendEvent: (_event: JobEvent) => {},
  sendProgress: (_progress: ModelProgress) => {},
  sendQuitRequest: () => {},
};

export class FakeChannel<T> {
  onmessage: (message: T) => void = () => {};
}

export const invoke = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
  const channel = args.onEvent as FakeChannel<JobEvent> | undefined;
  if (channel) fake.sendEvent = (event) => channel.onmessage(event);
  const progress = args.onProgress as FakeChannel<ModelProgress> | undefined;
  if (progress) fake.sendProgress = (p) => progress.onmessage(p);
  const quit = args.onRequest as FakeChannel<null> | undefined;
  if (quit) fake.sendQuitRequest = () => quit.onmessage(null);
  const handler = fake.handlers.get(command);
  if (!handler) throw new Error(`no fake for ${command}`);
  return handler(args);
});
