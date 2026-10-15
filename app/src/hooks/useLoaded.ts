import { useEffect, useState } from "react";

/**
 * The result of `load(key)` from the Rust side, loaded again when `key` changes and after
 * `delayMs` of quiet. `undefined` while loading (or with no key), `null` when it failed. An
 * answer for an older key is ignored. `load` must be a stable function, such as an import
 * from `api/`.
 */
export function useLoaded<K, T>(key: K | undefined, load: (key: K) => Promise<T>, delayMs = 0): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    setValue(undefined);
    if (key === undefined) return;
    let current = true;
    const timer = setTimeout(() => {
      load(key)
        .then((loaded) => current && setValue(loaded))
        .catch(() => current && setValue(null));
    }, delayMs);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, load, delayMs]);
  return value;
}
