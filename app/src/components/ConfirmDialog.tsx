import { useId } from "react";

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
}

/** Asks before something that cannot be undone or needs the user's word. The right-hand
 *  button has the focus: the safe choice before a `danger` action, the action itself when
 *  it is `primary`. */
export function ConfirmDialog(props: Props) {
  const { title, body, confirmLabel, confirmTone = "danger", keepLabel, onConfirm, onKeep } = props;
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
        <h2 className="t-title" id={titleId}>
          {title}
        </h2>
        <p className="text2 dialog-body">{body}</p>
        <div className="dialog-actions">
          {danger ? confirm : keep}
          {danger ? keep : confirm}
        </div>
      </div>
    </div>
  );
}
