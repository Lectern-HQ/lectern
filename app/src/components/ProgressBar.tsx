import { percentOf } from "../job/units";
import { progressProps } from "./progressProps";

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
  return (
    <div className={className ? `bar ${className}` : "bar"} {...progressProps(share, label)}>
      <i style={{ width: `${percentOf(share)}%` }} />
    </div>
  );
}
