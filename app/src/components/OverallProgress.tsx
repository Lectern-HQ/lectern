import { overallProgress, timeLeftOf, type Job } from "../job/model";
import { MEASURING_TIME_LEFT, timeLeft } from "../job/units";
import { ProgressBar } from "./ProgressBar";

/** The whole job's bar, its percentage, and about how long is left: the minutes once Rust
 *  can tell, a plain line while the transcription is still measuring its speed. */
export function OverallProgress({ job }: { job: Job }) {
  const share = overallProgress(job);
  const { minutes, timed } = timeLeftOf(job);
  const left = minutes !== undefined ? timeLeft(minutes) : timed ? MEASURING_TIME_LEFT : undefined;
  return (
    <div className="overall">
      <ProgressBar share={share} label="Overall progress" />
      <div className="between overall-line">
        <span className="t-small strong">{Math.round(share * 100)}%</span>
        {left && <span className="t-small text2">{left}</span>}
      </div>
    </div>
  );
}
