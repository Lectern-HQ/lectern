/** Calling a command that sends messages while it runs. */

import { Channel, invoke } from "@tauri-apps/api/core";

/**
 * Calls `command` with `args` plus a channel passed as `name`, whose messages go to
 * `onMessage` while the command runs.
 */
export function invokeStreaming<T, M>(
  command: string,
  args: Record<string, unknown>,
  name: string,
  onMessage: (message: M) => void,
): Promise<T> {
  const channel = new Channel<M>();
  channel.onmessage = onMessage;
  return invoke<T>(command, { ...args, [name]: channel });
}
