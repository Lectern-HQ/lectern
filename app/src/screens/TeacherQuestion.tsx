import { Banner } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { APP_NAME } from "../job/messages";

/** Props of {@link TeacherQuestion}. */
interface Props {
  /** The lecture's site, for example `mediaserver.unige.ch`. */
  host: string;
  /** Called when the user confirms the teacher's permission: the job starts. */
  onAllowed: () => void;
  /** Called when the user says downloads are not allowed: nothing is downloaded. */
  onRefused: () => void;
}

/**
 * Before the first download from a site: does the user have the teacher's permission?
 * {@link APP_NAME} cannot check it, so it asks once for each site and remembers the answer
 * (docs/decisions/0011-teacher-permission-per-site.md).
 */
export function TeacherQuestion({ host, onAllowed, onRefused }: Props) {
  return (
    <ConfirmDialog
      title="Do you have your teacher's permission?"
      body={`Your teacher decides for each recording whether it may be downloaded, and ${APP_NAME} cannot check it. A recording you may download usually shows a Download button on its page. ${APP_NAME} asks this once for ${host}: from then on, transcribe only recordings your teacher allows.`}
      confirmLabel="I have the teacher's permission to download this recording"
      confirmTone="primary"
      keepLabel="It is not allowed"
      onConfirm={onAllowed}
      onKeep={onRefused}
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
