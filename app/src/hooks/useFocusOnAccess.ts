import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A ref for the element that takes focus once the Keychain can be read again after it could
 * not: Try again is gone then, so focus moves on to what comes next. `unreadable` is the
 * licence's `keychainUnreadable`, `undefined` while it loads. Focus moves in the same
 * commit that takes Try again away, so it never rests on the page in between.
 */
export function useFocusOnAccess<T extends HTMLElement>(unreadable: boolean | undefined): RefObject<T | null> {
  const target = useRef<T>(null);
  const was = useRef(unreadable);
  useLayoutEffect(() => {
    if (was.current && unreadable === false) target.current?.focus();
    was.current = unreadable;
  }, [unreadable]);
  return target;
}
