import type { ReactNode } from "react";

/** A turning ring and the words saying what Lectern waits for, read by screen readers. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="wait" role="status">
      <span className="spin" aria-hidden="true" />
      {children}
    </p>
  );
}
