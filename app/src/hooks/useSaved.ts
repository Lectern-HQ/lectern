import { useCallback, useState } from "react";

import { useLoaded } from "./useLoaded";

/** Something Rust keeps, as last loaded or saved, and a way to change it. */
export interface Saved<T, V> {
  /** What Rust sent last; `undefined` while loading, `null` when loading failed. */
  value: T | null | undefined;
  /** Asks Rust to save `change`; `value` then shows what Rust sends back. A failed save changes nothing. */
  change: (change: V) => Promise<void>;
}

/**
 * Loads `load()` under `key`, and saves with `save`, which returns the value as Rust now has
 * it. The window never works out a saved value itself; it shows what Rust sends. `load` and
 * `save` must be stable functions, such as those in `api/`.
 */
export function useSaved<T, V>(key: string, load: () => Promise<T>, save: (change: V) => Promise<T>): Saved<T, V> {
  const loaded = useLoaded(key, load);
  const [saved, setSaved] = useState<T>();
  const change = useCallback(
    (next: V) =>
      save(next).then(
        (value) => setSaved(value),
        () => undefined,
      ),
    [save],
  );
  return { value: saved ?? loaded, change };
}
