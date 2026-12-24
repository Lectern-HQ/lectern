import { useCallback, useState } from "react";

import { useLoaded } from "./useLoaded";

/** Something Rust keeps, as last loaded or saved, and a way to show a save's result. */
export interface Saved<T> {
  /** What Rust sent last; `undefined` while loading, `null` when loading failed. */
  value: T | null | undefined;
  /**
   * Shows what `saving` (a call to Rust that returns the value as Rust now has it) sends
   * back. Resolves to nothing when saved, or to Rust's reason when it refused; then the
   * value stays as it was.
   */
  save: (saving: Promise<T>) => Promise<string | undefined>;
}

/**
 * Loads `load()` under `key` and shows each save's result. The window never works out a
 * saved value itself; it shows what Rust sends. `load` must be a stable function, such as
 * one from `api/`. Nothing is loaded without a `key`.
 */
export function useSaved<T>(key: string | undefined, load: () => Promise<T>): Saved<T> {
  const loaded = useLoaded(key, load);
  const [saved, setSaved] = useState<{ key?: string; value: T }>();
  const save = useCallback(
    (saving: Promise<T>) =>
      saving.then(
        (value) => {
          setSaved({ key, value });
          return undefined;
        },
        (reason: unknown) => String(reason),
      ),
    [key],
  );
  // What was saved under another key is older than what this one loads.
  return { value: saved && saved.key === key ? saved.value : loaded, save };
}
