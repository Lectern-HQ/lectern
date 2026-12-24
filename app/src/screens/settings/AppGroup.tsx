import { useState } from "react";

import { openFeedbackEmail } from "../../api/tauri";
import { Button } from "../../components/Button";
import { DownloadLatest } from "../../components/DownloadLatest";
import { Notice } from "../../components/Notice";
import { BadNote, SettingGroup, SettingRow } from "../../components/SettingRow";
import { UpdateActions, UpdateTitle } from "../../components/UpdateParts";
import type { Updates } from "../../hooks/useUpdate";
import { APP_NAME, APP_VERSION } from "../../job/messages";
import { SUPPORT_EMAIL } from "../../job/plans";
import { formatBytes } from "../../job/units";
import { checkLabel, checkNote, checkProblem, offersDownload, updateView, versionName } from "../../job/updateView";

/** Props of {@link AppGroup}. */
interface Props {
  /** The app's updates, checked again from here. */
  updates: Updates;
  /** Whether an update must wait for the lectures to be done. */
  waits: boolean;
  /** The speech model's size in bytes, once Rust has said. */
  modelBytes?: number;
  /** Shows what Lectern reads and sends. */
  onReadPrivacy: () => void;
  /** As in `SettingGroup`. */
  arrive: boolean;
}

/** The app itself: its version and updates, the speech model, Privacy and Feedback. */
export function AppGroup({ updates, waits, modelBytes, onReadPrivacy, arrive }: Props) {
  const { status } = updates;
  return (
    <SettingGroup title="App" arrive={arrive}>
      <VersionRow updates={updates} />
      {status?.kind === "available" && <AvailableVersion updates={updates} version={status.version} waits={waits} />}
      <SettingRow label="Speech model" note={modelBytes ? `Installed, ${formatBytes(modelBytes)}` : "Installed"} />
      <SettingRow label="Privacy" note={`What ${APP_NAME} reads and what it sends`}>
        <Button onClick={onReadPrivacy}>Read</Button>
      </SettingRow>
      <FeedbackRow />
    </SettingGroup>
  );
}

/** A new email to the support address in the user's own mail app. The address is always in the
 *  row, for someone without one. */
function FeedbackRow() {
  const [failed, setFailed] = useState(false);
  const write = () => {
    setFailed(false);
    openFeedbackEmail().catch(() => setFailed(true));
  };
  return (
    <SettingRow
      label="Feedback"
      note={
        failed ? (
          <BadNote>Your mail app did not open. You can still write to {SUPPORT_EMAIL}.</BadNote>
        ) : (
          `Problems and ideas are welcome at ${SUPPORT_EMAIL}.`
        )
      }
    >
      <Button onClick={write}>Write to us</Button>
    </SettingRow>
  );
}

/** This version, what the last check found and checking again. Only the version while updates
 *  are not set up, since then nothing is ever checked. */
function VersionRow({ updates: { status, progress, check } }: { updates: Updates }) {
  const label = versionName(APP_VERSION);
  if (status?.kind === "notSetUp") return <SettingRow label={label} />;
  const problem = checkProblem(status);
  const note = checkNote(status);
  return (
    <SettingRow
      label={label}
      note={
        note && (
          // A status even when it failed: the check at launch may have, long before Settings opens.
          <span className={problem && "setting-bad"} role="status">
            {note}
          </span>
        )
      }
    >
      <div className="actions setting-actions">
        <Button onClick={check} disabled={status === undefined || progress !== undefined}>
          {checkLabel(status)}
        </Button>
        {offersDownload(problem) && <DownloadLatest />}
      </div>
    </SettingRow>
  );
}

/** The published version, as the update notice words it: available, downloading, or failed. */
function AvailableVersion({ updates, version, waits }: { updates: Updates; version: string; waits: boolean }) {
  const view = updateView(updates, version, waits);
  return (
    <div className="setting-notice">
      <Notice
        title={<UpdateTitle view={view} />}
        actions={<UpdateActions view={view} onInstall={updates.install} onCancel={updates.cancel} />}
        alert={view.tone === "warn"}
      >
        {view.body}
      </Notice>
    </div>
  );
}
