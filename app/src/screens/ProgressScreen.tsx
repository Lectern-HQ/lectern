import { useState } from "react";

import type { Transcript } from "../api/tauri";
import { AwakeNote } from "../components/AwakeNote";
import { Banner } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FailureBanner } from "../components/FailureBanner";
import { StepList } from "../components/StepList";
import { failureMessage } from "../job/failures";
import type { Job } from "../job/model";
import { SUBTITLE_EXTENSIONS } from "../job/exports";
import { APP_NAME, phrase } from "../job/messages";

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
  /** Called when the user opens the finished transcript. */
  onOpen: () => void;
}

/** One job's steps, with progress, Cancel, and what happened at the end. */
export function ProgressScreen({ job, transcript, onCancel, onDone, onRetry, onOpen }: Props) {
  const [confirming, setConfirming] = useState(false);
  // Rust may say the job is done a moment before the transcript arrives: still running then.
  // Once the command has failed, the screen shows that, whichever of Rust's two answers
  // (the last state, the command's result) came first.
  const running = (job.state === "running" || job.state === "done") && !transcript && !job.failure;
  const cancelled = job.state === "cancelled" || job.failure?.kind === "cancelled";
  const failure = cancelled ? undefined : job.failure;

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
          Saved as {transcript.fileName} and as subtitles ({SUBTITLE_EXTENSIONS}) in {transcript.folder}.
          {transcript.media && ` The recording is kept as ${transcript.media}.`}
        </Banner>
      )}

      <footer className="between screen-foot">
        <div className="t-small text2 foot-notes">
          {running ? (
            <>
              <AwakeNote activity="works" />
              <div className="t-cap foot-times">
                Typical times: download under a minute, transcription 4 to 6 minutes for a 1h45 lecture.
              </div>
            </>
          ) : (
            !transcript && <div>Nothing was uploaded. The files {APP_NAME} made were deleted.</div>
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
            {transcript && (
              <button className="btn btn-primary" type="button" onClick={onOpen}>
                Open transcript
              </button>
            )}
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
          body={phrase("stopDiscards")}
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
  // The same words as the failure banner's general titles, from the shared list.
  if (job.state === "cancelled" || job.failure?.kind === "cancelled") {
    return failureMessage({ kind: "cancelled" }).title;
  }
  if (job.state === "failed" || job.failure) return failureMessage({ kind: "other", detail: "" }).title;
  return "Transcribing your lecture";
}
