import { useEffect, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

import { Button } from "./Button";

/** One button of a {@link Dialog}. */
export interface DialogAction {
  /** The words on it. */
  label: string;
  /** How it looks: `outline` (the default) for the ways that lose nothing. */
  tone?: "outline" | "primary" | "danger";
  /** Called when the user picks it. */
  onClick: () => void;
}

/** Props of {@link Dialog}. */
interface Props {
  /** The question, for example "Stop this transcription?". */
  title: string;
  /** What each answer does. */
  children: ReactNode;
  /** Up to three buttons, the one that changes nothing first and the action last. */
  actions: readonly DialogAction[];
  /** Called on Escape: closes the dialog and changes nothing. */
  onClose: () => void;
}

/** From this many buttons on, the dialog is the wider one. */
const WIDE_FROM = 3;

/** Asks before something that cannot be undone or needs the user's word. The focus starts on
 *  the `primary` button, else on the first, stays inside, and goes back where it was once the
 *  dialog closes. */
export function Dialog({ title, children, actions, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const main = Math.max(0, actions.findIndex((action) => action.tone === "primary"));
  useFocusInside(box, main);
  useDialogKeys(box, onClose);
  return (
    <div className="scrim">
      <div
        ref={box}
        className={actions.length >= WIDE_FROM ? "dialog dialog-wide" : "dialog"}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
      >
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-text`}>{children}</p>
        <div className="dialog-actions">
          {actions.map(({ label, tone, onClick }) => (
            <Button key={label} tone={tone} onClick={onClick}>
              {label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Focuses button `index` of `box` when it opens, and what had the focus before when it closes.
 *  A layout effect, so a page drawn in the same moment can still take the focus after it. */
function useFocusInside(box: RefObject<HTMLElement | null>, index: number) {
  const first = useRef(index);
  useLayoutEffect(() => {
    const opener = document.activeElement;
    box.current?.querySelectorAll("button")[first.current]?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [box]);
}

/** Escape closes `box`, and Tab goes round its buttons; only in the dialog on top, the last in
 *  the page. Tab is moved here, since macOS's web view otherwise skips buttons. */
function useDialogKeys(box: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const open = document.querySelectorAll('[aria-modal="true"]');
      if (!box.current || open[open.length - 1] !== box.current) return;
      if (event.key !== "Escape" && event.key !== "Tab") return;
      // Closing this one puts the one under it on top, whose listener may run next.
      event.stopImmediatePropagation();
      if (event.key === "Escape") return onClose();
      event.preventDefault();
      const buttons = [...box.current.querySelectorAll("button")];
      const at = buttons.findIndex((button) => button === document.activeElement);
      const next = event.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : (at + 1) % buttons.length;
      buttons[next]?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [box, onClose]);
}
