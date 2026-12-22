/**
 * A stand-in for the Rust side, shared by the interface tests (`fakeTauri.ts`) and the
 * end-to-end tests (`e2e/harness.ts`): answers each command from `fake.handlers` and lets a
 * test send what Rust sends on the command's channels. Holds no test library.
 */

import type { LinkKey, ModelProgress, QueueView } from "../src/api/tauri";
import type { JobView } from "../src/job/view";

/** Answers one command, given its arguments. */
type Handler = (args: Record<string, unknown>) => unknown;

/** A channel the window passes to a command: a test calls its handler as Rust would. */
interface Listener<T> {
  /** Receives each message. */
  onmessage: (message: T) => void;
}

/** The answers by command, and the channels of the last call that passed each one. */
export const fake = {
  handlers: new Map<string, Handler>(),
  sendState: (_view: JobView) => {},
  sendProgress: (_progress: ModelProgress) => {},
  sendQuitRequest: () => {},
  sendAsking: () => {},
  sendLink: (_key: LinkKey) => {},
  sendQueue: (_queue: QueueView) => {},
};

/** Keeps the channels in `args`, then answers `command` with its handler; throws without one. */
export async function answer(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const channel = args.onEvent as Listener<JobView> | undefined;
  if (channel) fake.sendState = (view) => channel.onmessage(view);
  const progress = args.onProgress as Listener<ModelProgress> | undefined;
  if (progress) fake.sendProgress = (p) => progress.onmessage(p);
  const quit = args.onRequest as Listener<null> | undefined;
  if (quit) fake.sendQuitRequest = () => quit.onmessage(null);
  const asking = args.onAsking as Listener<null> | undefined;
  if (asking) fake.sendAsking = () => asking.onmessage(null);
  const link = args.onLink as Listener<LinkKey> | undefined;
  if (link) fake.sendLink = (key) => link.onmessage(key);
  const queue = args.onQueue as Listener<QueueView> | undefined;
  if (queue) fake.sendQueue = (view) => queue.onmessage(view);
  const handler = fake.handlers.get(command);
  if (!handler) throw new Error(`no fake for ${command}`);
  return handler(args);
}
