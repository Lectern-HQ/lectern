import type { Transcript } from "../api/tauri";
import { APP_NAME } from "../job/messages";
import { AwakeNote } from "./AwakeNote";
import { Button } from "./Button";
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
 *  kept and the ways on. Retry is in the failure's notice. */
export function ProgressFooter({ running, transcript, onCancel, onDone, onOpen }: Props) {
  return (
    <footer className="between screen-foot">
      <div className="t-small text2">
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
        <Button tone="danger" onClick={onCancel}>
          Stop
        </Button>
      ) : (
        <div className="foot-actions">
          <Button onClick={onDone}>
            {transcript ? "Transcribe another lecture" : "Back to start"}
          </Button>
          {transcript && (
            <Button tone="primary" onClick={onOpen}>
              Open transcript
            </Button>
          )}
        </div>
      )}
    </footer>
  );
}
