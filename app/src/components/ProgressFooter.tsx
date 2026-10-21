import type { Transcript } from "../api/tauri";
import { APP_NAME } from "../job/messages";
import { AwakeNote } from "./AwakeNote";
import { Icon } from "./Icons";

/** Props of {@link ProgressFooter}. */
interface Props {
  /** Whether the job still runs. */
  running: boolean;
  /** Set once the job is done. */
  transcript?: Transcript;
  /** The user pressed Stop (the screen asks before stopping). */
  onCancel: () => void;
  /** The user leaves the screen. */
  onDone: () => void;
  /** The user opens the finished transcript. */
  onOpen: () => void;
}

/** The progress screen's foot: while running, the awake note and Stop; after, what was
 *  kept and the ways on. Retry is in the failure's banner. */
export function ProgressFooter({ running, transcript, onCancel, onDone, onOpen }: Props) {
  return (
    <footer className="between screen-foot">
      <div className="t-small text2 foot-notes">
        {running ? (
          <AwakeNote activity="transcribes" />
        ) : (
          !transcript && (
            <div className="foot-line">
              <Icon name="clock" small />
              Nothing was uploaded. The files {APP_NAME} made were deleted.
            </div>
          )
        )}
      </div>
      {running ? (
        <button className="btn btn-danger" type="button" onClick={onCancel}>
          Stop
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
        </div>
      )}
    </footer>
  );
}
