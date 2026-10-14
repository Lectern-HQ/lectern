import { useState } from "react";

import type { Transcript } from "../api/tauri";
import { Banner } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FailureBanner } from "../components/FailureBanner";
import { Icon } from "../components/Icons";
import { StepList } from "../components/StepList";
import { failureMessage } from "../job/failures";
import type { Job } from "../job/model";
import { displayFolder, fileName } from "../job/paths";

/** Props of {@link ProgressScreen}. */
interface Props {
  /** The job shown, with the state of each step. */
  job: Job;
  /** Set once the job is done. */
  transcript?: Transcript;
  /** Called when the user confirms Cancel. */
  onCancel: () => void;
  /** Called when the user leaves the screen after the job ended. */
  onDone: () => void;
  /** Called when the user runs the same job again after it failed. */
  onRetry: () => void;
}

/** One job's steps, with progress, Cancel, and what happened at the end. */
export function ProgressScreen({ job, transcript, onCancel, onDone, onRetry }: Props) {
  const [confirming, setConfirming] = useState(false);
  const running = job.state === "running" && !transcript;
  const failure = job.state === "failed" ? job.failure : undefined;

  return (
    <>
      <header>
        <h1 className="t-title">{heading(job, transcript)}</h1>
        <div className="t-small text2 code screen-sub">{job.source.replace(/^https:\/\//, "")}</div>
      </header>

      <StepList steps={job.steps} />

      {failure && <FailureBanner failure={failure} />}
      {transcript && (
        <Banner tone="info" icon="check" title={transcript.title}>
          Saved as {fileName(transcript.files.txt)} and as subtitles (.srt, .vtt) in{" "}
          {displayFolder(transcript.files.txt)}.
        </Banner>
      )}

      <footer className="between screen-foot">
        <div className="t-small text2 foot-notes">
          {running ? (
            <>
              <div className="foot-line">
                <Icon name="clock" small />
                Your computer stays awake while Lectern works.
              </div>
              <div className="t-cap foot-times">
                Typical times: download under a minute, transcription 4 to 6 minutes for a 1h45 lecture.
              </div>
            </>
          ) : (
            !transcript && <div>Nothing was uploaded. The files Lectern made were deleted.</div>
          )}
        </div>
        {running ? (
          <button className="btn btn-danger" type="button" onClick={() => setConfirming(true)}>
            Cancel
          </button>
        ) : (
          <div className="foot-actions">
            <button className="btn" type="button" onClick={onDone}>
              {transcript ? "Transcribe another lecture" : "Back to start"}
            </button>
            {failure && failureMessage(failure).retry && (
              <button className="btn btn-primary" type="button" onClick={onRetry}>
                Retry
              </button>
            )}
          </div>
        )}
      </footer>

      {confirming && running && (
        <ConfirmDialog
          title="Stop this transcription?"
          body="Lectern will stop now and delete the files it made so far."
          confirmLabel="Stop and discard"
          keepLabel="Keep going"
          onConfirm={() => {
            setConfirming(false);
            onCancel();
          }}
          onKeep={() => setConfirming(false)}
        />
      )}
    </>
  );
}

/** The screen's title for the job's state. */
function heading(job: Job, transcript: Transcript | undefined): string {
  if (transcript) return "Your transcript is ready";
  if (job.state === "failed") return "The transcription stopped";
  if (job.state === "cancelled") return "Transcription cancelled";
  return "Transcribing your lecture";
}
