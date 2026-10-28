/** A stand-in for the Rust side, for tests: records calls and lets a test send job states. */

import { vi } from "vitest";

import type { DropEvent, ModelProgress } from "../src/api/tauri";
import type { JobView } from "../src/job/view";

type Handler = (args: Record<string, unknown>) => unknown;

export const fake = {
  handlers: new Map<string, Handler>(),
  sendState: (_view: JobView) => {},
  sendProgress: (_progress: ModelProgress) => {},
  sendQuitRequest: () => {},
  sendDrop: (_event: DropEvent) => {},
};

export class FakeChannel<T> {
  onmessage: (message: T) => void = () => {};
}

export const invoke = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
  const channel = args.onEvent as FakeChannel<JobView> | undefined;
  if (channel) fake.sendState = (view) => channel.onmessage(view);
  const progress = args.onProgress as FakeChannel<ModelProgress> | undefined;
  if (progress) fake.sendProgress = (p) => progress.onmessage(p);
  const drop = args.onDrop as FakeChannel<DropEvent> | undefined;
  if (drop) fake.sendDrop = (event) => drop.onmessage(event);
  const quit = args.onRequest as FakeChannel<null> | undefined;
  if (quit) fake.sendQuitRequest = () => quit.onmessage(null);
  const handler = fake.handlers.get(command);
  if (!handler) throw new Error(`no fake for ${command}`);
  return handler(args);
});

/**
 * Stands in for the Rust side's list of sites where the user confirmed the teacher's
 * permission (`download_permission` and `confirm_downloads`), starting with `confirmed`.
 * Returns the list, so a test can see what was confirmed.
 */
export function fakePermissions(confirmed: string[] = []): Set<string> {
  const sites = new Set(confirmed);
  const hostOf = (args: Record<string, unknown>) => new URL(String(args.link)).hostname;
  fake.handlers.set("download_permission", (args) => ({ host: hostOf(args), confirmed: sites.has(hostOf(args)) }));
  fake.handlers.set("confirm_downloads", (args) => {
    sites.add(hostOf(args));
    return { host: hostOf(args), confirmed: true };
  });
  return sites;
}
