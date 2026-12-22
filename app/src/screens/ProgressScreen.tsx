import { useState, type ReactNode } from "react";

import type { Transcript } from "../api/tauri";
import { Dialog } from "../components/Dialog";
import { FailureNotice } from "../components/FailureNotice";
import { Notice } from "../components/Notice";
import { OverallProgress } from "../components/OverallProgress";
import { ProgressFooter } from "../components/ProgressFooter";
import { SavedNotice } from "../components/SavedNotice";
import { StepList } from "../components/StepList";
import { failureMessage, withFailureReason, type FailureAction } from "../job/failures";
import { shownLink } from "../job/link";
import type { Job } from "../job/model";
import { phrase } from "../job/messages";

/** Props of {@link ProgressScreen}. */
interface Props {
  /** The job shown, with the state of each step. */
  job: Job;
  /** Set once the job is done. */
  transcript?: Transcript;
  /** Called when the user confirms Stop. */
  onCancel: () => void;
  /** Called when the user leaves the screen after the job ended. */
  onDone: () => void;
  /** Called when the user runs the same job again after it failed. */
  onRetry: () => void;
  /** Called when the user takes the failure's other way out. */
  onFailureAction: (action: FailureAction) => void;
  /** Called when the user opens the finished transcript. */
  onOpen: () => void;
  /** Shown in place of the failure notice when Rust refused the job for want of a plan, once
   *  the licence says why; the shared words are shown until then. */
  needsPlan?: ReactNode;
}

/** One job's steps, with overall progress, Stop, and what happened at the end. */
export function ProgressScreen(props: Props) {
  const { job, transcript, onCancel, onDone, onRetry, onFailureAction, onOpen, needsPlan } = props;
  const [confirming, setConfirming] = useState(false);
  // Rust may say the job is done a moment before the transcript arrives: still running then.
  // Once the command has failed, the screen shows that, whichever of Rust's two answers
  // (the last state, the command's result) came first.
  const running = (job.state === "running" || job.state === "done") && !transcript && !job.failure;
  const failure = isCancelled(job) ? undefined : job.failure;

  return (
    <div className="progress">
      <header>
        <h1 className="page-title">{heading(job, transcript)}</h1>
        <div className="t-small text2 code screen-sub">{shownLink(job.source)}</div>
      </header>

      {running && job.steps.some((step) => step.state === "running") && <OverallProgress job={job} />}

      <StepList steps={withFailureReason(job.steps, failure)} />

      {failure?.kind === "noPlan" && needsPlan
        ? needsPlan
        : failure && <FailureNotice failure={failure} onRetry={onRetry} onAction={onFailureAction} />}
      {isCancelled(job) && <CancelledNotice />}
      {transcript && <SavedNotice transcript={transcript} />}

      <ProgressFooter
        running={running}
        transcript={transcript}
        onCancel={() => setConfirming(true)}
        onDone={onDone}
        onOpen={onOpen}
      />

      {confirming && running && (
        <StopQuestion
          onKeep={() => setConfirming(false)}
          onStop={() => {
            setConfirming(false);
            onCancel();
          }}
        />
      )}
    </div>
  );
}

/** Whether the user stopped the job, whichever of Rust's two answers said so first. */
function isCancelled(job: Job): boolean {
  return job.state === "cancelled" || job.failure?.kind === "cancelled";
}

/** What the design shows after the user stopped the job: a result, not a problem, so it has
 *  no Retry. Its words are the cancelled failure's in `app/shared/failures.json`. */
function CancelledNotice() {
  const { title, body } = failureMessage({ kind: "cancelled" });
  return <Notice title={title}>{body}</Notice>;
}

/** The screen's title for the job's state. After a failure it stays, as in the design: the
 *  notice says what happened. */
function heading(job: Job, transcript: Transcript | undefined): string {
  if (transcript) return "Your transcript is ready";
  // The same words as the cancelled notice's title, from the shared list.
  if (isCancelled(job)) return failureMessage({ kind: "cancelled" }).title;
  return "Transcribing your lecture";
}

/** Asks before stopping the job, which discards what is done. */
function StopQuestion({ onKeep, onStop }: { onKeep: () => void; onStop: () => void }) {
  return (
    <Dialog
      title="Stop this transcription?"
      actions={[
        { label: "Keep going", onClick: onKeep },
        { label: "Stop and discard", tone: "danger", onClick: onStop },
      ]}
      onClose={onKeep}
    >
      {phrase("stopDiscards")}
    </Dialog>
  );
}
