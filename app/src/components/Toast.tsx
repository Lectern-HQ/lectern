/** How long a toast stays on screen, in milliseconds. */
export const TOAST_MS = 4000;

/** How an action went, for a toast. */
export interface ToastNote {
  /** What happened, as a whole sentence. */
  text: string;
  /** Whether it worked: red if not. */
  ok: boolean;
}

/** A short note at the bottom of the window saying how the last action went, such as a copy;
 *  screen readers say at once that it did not work. Whoever keeps the note clears it after {@link TOAST_MS}. */
export function Toast({ note }: { note?: ToastNote }) {
  if (!note) return null;
  return (
    <p className={note.ok ? "toast" : "toast toast-bad"} role={note.ok ? "status" : "alert"}>
      {note.text}
    </p>
  );
}
