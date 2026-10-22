import { Icon } from "./Icons";

/** How long a toast stays on screen, in milliseconds. */
export const TOAST_MS = 4000;

/** How an action went, for a toast. */
export interface Notice {
  /** What happened, as a whole sentence. */
  text: string;
  /** Whether it worked: a check if so, a warning sign if not. */
  ok: boolean;
}

/** A short note at the bottom of the main area saying how the last action went, such as a
 *  copy or an export. Whoever keeps the notice clears it after {@link TOAST_MS}. */
export function Toast({ notice }: { notice?: Notice }) {
  if (!notice) return null;
  return (
    <div className="toast" role="status">
      <Icon name={notice.ok ? "check" : "warning"} small />
      <span>{notice.text}</span>
    </div>
  );
}
