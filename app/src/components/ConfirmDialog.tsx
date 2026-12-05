import { useEffect, useId, useState } from "react";

import { Icon } from "./Icons";

/** Props of {@link ConfirmDialog}. */
interface Props {
  /** The question, for example "Stop this transcription?". */
  title: string;
  /** What happens if the user confirms. */
  body: string;
  /** The label of the button that does it. */
  confirmLabel: string;
  /** How the confirm button looks: `danger` (the default) when it cannot be undone. */
  confirmTone?: "danger" | "primary";
  /** The label of the button that changes nothing (it has the focus). */
  keepLabel: string;
  /** Called when the user confirms. */
  onConfirm: () => void;
  /** Called when the user keeps things as they are. */
  onKeep: () => void;
  /** When given, Escape and a close button cancel without either answer, and the focus
   *  goes back to what had it before the dialog opened. */
  onClose?: () => void;
}

/** Asks before something that cannot be undone or needs the user's word. The right-hand
 *  button has the focus: the safe choice before a `danger` action, the action itself when
 *  it is `primary`. */
export function ConfirmDialog(props: Props) {
  const { title, body, confirmLabel, confirmTone = "danger", keepLabel, onConfirm, onKeep } = props;
  const close = useClose(props.onClose);
  const danger = confirmTone === "danger";
  const confirm = (
    <button className={`btn btn-${confirmTone}`} type="button" autoFocus={!danger} onClick={onConfirm}>
      {confirmLabel}
    </button>
  );
  const keep = (
    <button className={danger ? "btn btn-primary" : "btn"} type="button" autoFocus={danger} onClick={onKeep}>
      {keepLabel}
    </button>
  );
  const titleId = useId();
  return (
    <div className="scrim">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="dialog-head">
          <h2 className="t-title" id={titleId}>
            {title}
          </h2>
          {close && (
            <button className="ib" type="button" aria-label="Close" onClick={close}>
              <Icon name="close" />
            </button>
          )}
        </div>
        <p className="text2 dialog-body">{body}</p>
        <div className="dialog-actions">
          {danger ? confirm : keep}
          {danger ? keep : confirm}
        </div>
      </div>
    </div>
  );
}

/** The cancel of a dialog that has `onClose`, also bound to Escape: focus goes back to the
 *  element that had it when the dialog opened, then `onClose` runs. */
function useClose(onClose?: () => void) {
  // Read while rendering: the dialog's autofocus moves the focus before any effect runs.
  const [opener] = useState(() => document.activeElement);
  const close = onClose && (() => {
    if (opener instanceof HTMLElement) opener.focus();
    onClose();
  });
  useEffect(() => {
    if (!close) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);
  return close;
}
