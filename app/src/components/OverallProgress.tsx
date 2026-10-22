import { minutesLeft, overallProgress, type Job } from "../job/model";
import { timeLeft } from "../job/units";
import { ProgressBar } from "./ProgressBar";

/** The whole job's bar, its percentage, and about how long is left when Rust can tell. */
export function OverallProgress({ job }: { job: Job }) {
  const share = overallProgress(job);
  const left = minutesLeft(job);
  return (
    <div className="overall">
      <ProgressBar share={share} label="Overall progress" />
      <div className="between overall-line">
        <span className="t-small strong">{Math.round(share * 100)}%</span>
        {left !== undefined && <span className="t-small text2">{timeLeft(left)}</span>}
      </div>
    </div>
  );
}
