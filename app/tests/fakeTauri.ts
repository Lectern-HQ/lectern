/** A stand-in for the Rust side, for tests: records calls and lets a test send job events. */

import { vi } from "vitest";

import type { JobEvent } from "../src/job/events";

type Handler = (args: Record<string, unknown>) => unknown;

export const fake = {
  handlers: new Map<string, Handler>(),
  sendEvent: (_event: JobEvent) => {},
};

export class FakeChannel<T> {
  onmessage: (message: T) => void = () => {};
}

export const invoke = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
  const channel = args.onEvent as FakeChannel<JobEvent> | undefined;
  if (channel) fake.sendEvent = (event) => channel.onmessage(event);
  const handler = fake.handlers.get(command);
  if (!handler) throw new Error(`no fake for ${command}`);
  return handler(args);
});
