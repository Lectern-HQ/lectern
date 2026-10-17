/** The line under a screen's tools saying how the last action went; nothing without one. */
export function StatusLine({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="t-cap status-line" role="status">
      {text}
    </p>
  );
}
