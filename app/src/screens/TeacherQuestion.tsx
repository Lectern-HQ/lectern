import { Banner } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { APP_NAME } from "../job/messages";

/** Props of {@link TeacherQuestion}. */
interface Props {
  /** Called when the user says downloads are allowed: the job starts. */
  onAllowed: () => void;
  /** Called when the user says they are not: nothing is downloaded. */
  onRefused: () => void;
  /** Called on Escape or the close button: no answer is recorded and nothing starts. */
  onClose: () => void;
}

/**
 * Before each download: does the teacher allow it? {@link APP_NAME} cannot check yet
 * (docs/decisions/0010-teacher-download-permission.md), so it asks.
 */
export function TeacherQuestion({ onAllowed, onRefused, onClose }: Props) {
  return (
    <ConfirmDialog
      title="Does your teacher allow downloads?"
      body={`Your teacher decides for each recording whether it may be downloaded, and ${APP_NAME} cannot check it yet. Continue only if the recording offers a download or your teacher said it is allowed.`}
      confirmLabel="It is allowed"
      confirmTone="primary"
      keepLabel="It is not allowed"
      onConfirm={onAllowed}
      onKeep={onRefused}
      onClose={onClose}
    />
  );
}

/** Above the link once the user said downloads are off for this lecture, until it changes. */
export function NotAllowedBanner({ onBack }: { onBack: () => void }) {
  return (
    <Banner tone="info" icon="info" title="Downloads are turned off for this lecture">
      {APP_NAME} did not download it.
      <div className="banner-actions">
        <button className="btn btn-primary btn-sm" type="button" onClick={onBack}>
          Back to start
        </button>
      </div>
    </Banner>
  );
}
