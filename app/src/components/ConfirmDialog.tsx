import { useId } from "react";

interface Props {
  title: string;
  body: string;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
  onKeep: () => void;
}

/** Asks before something that cannot be undone. The safe choice has the focus. */
export function ConfirmDialog({ title, body, confirmLabel, keepLabel, onConfirm, onKeep }: Props) {
  const titleId = useId();
  return (
    <div className="scrim">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 className="t-title" id={titleId}>
          {title}
        </h2>
        <p className="text2 dialog-body">{body}</p>
        <div className="dialog-actions">
          <button className="btn btn-danger" type="button" onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button className="btn btn-primary" type="button" autoFocus onClick={onKeep}>
            {keepLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
