/** Props of {@link ProgressBar}. */
interface Props {
  /** How much is done, from 0 to 1. */
  share: number;
  /** What the bar measures, read by screen readers. */
  label: string;
  /** Extra class for its place in the layout. */
  className?: string;
}

/** A progress bar, announced to screen readers as a percentage. */
export function ProgressBar({ share, label, className }: Props) {
  const percent = Math.round(Math.min(Math.max(share, 0), 1) * 100);
  return (
    <div
      className={className ? `bar ${className}` : "bar"}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={label}
    >
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}
