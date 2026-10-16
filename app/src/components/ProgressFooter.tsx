import type { Transcript } from "../api/tauri";
import { failureMessage, type JobFailure } from "../job/failures";
import { APP_NAME } from "../job/messages";
import { AwakeNote } from "./AwakeNote";

/** Props of {@link ProgressFooter}. */
interface Props {
  /** Whether the job still runs. */
  running: boolean;
  /** Set once the job is done. */
  transcript?: Transcript;
  /** Why the job stopped, unless the user cancelled it. */
  failure?: JobFailure;
  /** The user pressed Cancel (the screen asks before stopping). */
  onCancel: () => void;
  /** The user leaves the screen. */
  onDone: () => void;
  /** The user opens the finished transcript. */
  onOpen: () => void;
  /** The user runs the same job again. */
  onRetry: () => void;
}

/** The progress screen's foot: while running, the awake note and Cancel; after, what was
 *  kept and the ways on. */
export function ProgressFooter({ running, transcript, failure, onCancel, onDone, onOpen, onRetry }: Props) {
  return (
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
        <button className="btn btn-danger" type="button" onClick={onCancel}>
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
  );
}
