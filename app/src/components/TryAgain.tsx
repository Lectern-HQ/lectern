/** Props of {@link TryAgain}. */
interface Props {
  /** Has Rust read the licence again, or run the refused job again. */
  onClick?: () => void;
  /** Whether that is under way: the button is off until it ends. */
  busy?: boolean;
  /** Whether it is the main button of its panel. */
  primary?: boolean;
}

/** Try again, after the Keychain could not be read. Off while the licence is read again, so
 *  the Keychain's questions never pile up. */
export function TryAgain({ onClick, busy = false, primary = false }: Props) {
  return (
    <button
      className={primary ? "btn btn-primary btn-sm" : "btn btn-sm"}
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
    >
      Try again
    </button>
  );
}
