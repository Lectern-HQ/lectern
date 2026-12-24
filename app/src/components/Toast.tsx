import type { ToastNote } from "../job/messages";

/** A short note at the bottom of the window saying how the last action went, such as a copy;
 *  screen readers say at once that it did not work. Whoever keeps the note clears it. */
export function Toast({ note }: { note?: ToastNote }) {
  if (!note) return null;
  return (
    <p className={note.ok ? "toast" : "toast toast-bad"} role={note.ok ? "status" : "alert"}>
      {note.text}
    </p>
  );
}
