import { useState } from "react";

import { Banner } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { APP_NAME } from "../job/messages";

/** Props of {@link TeacherQuestion}. */
interface Props {
  /** The lecture's link. */
  link: string;
  /** Whether the question is asked now (the user pressed Transcribe). */
  asking: boolean;
  /** Called when the user says downloads are allowed: the job starts. */
  onAllowed: () => void;
  /** Called when the question goes away without a download. */
  onDone: () => void;
}

/**
 * Before each download: does the teacher allow it? {@link APP_NAME} cannot check yet
 * (docs/decisions/0010-teacher-download-permission.md), so it asks. When downloads are off
 * for a lecture, nothing is downloaded, and the screen says so until the link changes.
 */
export function TeacherQuestion({ link, asking, onAllowed, onDone }: Props) {
  const [refused, setRefused] = useState<string>();
  return (
    <>
      {refused === link && (
        <Banner tone="warn" icon="warning" title="Downloads are turned off for this lecture">
          The teacher did not allow downloads, so {APP_NAME} does not download it. You can ask your teacher for the
          file.
        </Banner>
      )}
      {asking && (
        <ConfirmDialog
          title="Does your teacher allow downloads?"
          body={`Your teacher decides for each recording whether it may be downloaded, and ${APP_NAME} cannot check it yet. Continue only if the recording offers a download or your teacher said it is allowed.`}
          confirmLabel="It is allowed"
          confirmTone="primary"
          keepLabel="Cancel"
          onConfirm={() => {
            setRefused(undefined);
            onAllowed();
          }}
          other={{
            label: "It is not allowed",
            onClick: () => {
              setRefused(link);
              onDone();
            },
          }}
          onKeep={onDone}
        />
      )}
    </>
  );
}
