import { percentOf } from "../job/units";

/** Props of {@link ProgressBar}. */
interface Props {
  /** How much is done, from 0 to 1. */
  share: number;
  /** What it is the progress of, for screen readers: the title it is under. */
  label: string;
}

/** A thin bar, as wide as what it is in, that fills with yellow as the work goes on. */
export function ProgressBar({ share, label }: Props) {
  return <progress className="progress" aria-label={label} value={percentOf(share)} max={100} />;
}
