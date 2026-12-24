import { useEffect, useRef, type RefObject } from "react";

/** A ref for the heading of a list with `count` rows, or for what replaces the last one: it takes
 *  the focus when a row goes with the focus on it. */
export function useFocusWhenRowGoes<T extends HTMLElement>(count: number): RefObject<T | null> {
  const target = useRef<T>(null);
  const before = useRef(count);
  useEffect(() => {
    if (count < before.current && document.activeElement === document.body) target.current?.focus();
    before.current = count;
  }, [count]);
  return target;
}
