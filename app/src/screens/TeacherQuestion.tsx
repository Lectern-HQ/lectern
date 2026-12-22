import { APP_NAME } from "../job/messages";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Notice } from "../components/Notice";

/** Props of {@link TeacherQuestion}. */
interface Props {
  /** Called when the user says downloads are allowed: the job starts. */
  onAllowed: () => void;
  /** Called when the user says they are not: nothing is downloaded. */
  onRefused: () => void;
  /** Called on Escape or Cancel: no answer is recorded and nothing starts. */
  onClose: () => void;
}

/**
 * Before each download: does the teacher allow it? {@link APP_NAME} cannot check yet
 * (docs/decisions/0010-teacher-download-permission.md), so it asks.
 */
export function TeacherQuestion({ onAllowed, onRefused, onClose }: Props) {
  return (
    <Dialog
      title="Does your teacher allow downloads?"
      actions={[
        { label: "Cancel", onClick: onClose },
        { label: "It is not allowed", onClick: onRefused },
        { label: "It is allowed", tone: "primary", onClick: onAllowed },
      ]}
      onClose={onClose}
    >
      {`Your teacher decides for each recording whether it may be downloaded, and ${APP_NAME} cannot check it yet. Continue only if the recording offers a download or your teacher said it is allowed.`}
    </Dialog>
  );
}

/** Above the link once the user said downloads are off for this lecture, until it changes. */
export function NotAllowedNotice({ onBack }: { onBack: () => void }) {
  const back = (
    <Button tone="primary" onClick={onBack}>
      Back to start
    </Button>
  );
  return (
    <Notice title="Downloads are turned off for this lecture" actions={back}>
      {APP_NAME} did not download it.
    </Notice>
  );
}
