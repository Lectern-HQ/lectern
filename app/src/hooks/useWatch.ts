import { useEffect } from "react";

/** Starts listening to Rust once, when the screen first shows: `watch` opens the channel
 *  (such as `watchDrops`). Outside the app there is nothing to listen to, so a refusal is
 *  ignored. The one way the window starts a channel. */
export function useWatch(watch: () => Promise<void>): void {
  useEffect(() => {
    watch().catch(() => undefined);
    // Once only: a later `watch` would open a second channel.
  }, []);
}
