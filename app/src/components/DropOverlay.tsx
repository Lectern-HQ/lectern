/** While a file is dragged over the window: where to drop it. */
export function DropOverlay({ hovering }: { hovering?: boolean }) {
  if (!hovering) return null;
  return (
    <div className="drop-overlay" aria-live="polite">
      <span className="drop-overlay-text">Drop your cookies.txt to log in with it</span>
    </div>
  );
}
