/** A stand-in for the Rust side, for the interface tests: records calls and lets a test send
 *  job states. The fake itself is `fakeRust.ts`, shared with the end-to-end tests. */

import { vi } from "vitest";

import { answer } from "./fakeRust";

export { fake } from "./fakeRust";

/** A stand-in for Tauri's `Channel`: a test calls `onmessage` as Rust would send. */
export class FakeChannel<T> {
  onmessage: (message: T) => void = () => {};
}

/** Tauri's `invoke`, answered by the fake and recorded for the tests to check. */
export const invoke = vi.fn(answer);

/** The calls made to Rust under `command`, with their arguments. */
export function calls(command: string) {
  return invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
}
