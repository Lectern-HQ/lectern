import type { UpdateView } from "../job/updateView";
import { DownloadLatest } from "./DownloadLatest";
import { ProgressBar } from "./ProgressBar";

/** What `UpdateInstall` shows and does. */
interface UpdateInstallProps {
  /** The update as the banner words it. */
  view: UpdateView;
  /** Starts the install. */
  onInstall: () => void;
  /** Stops the download. */
  onCancel: () => void;
}

/** Under an update's message: the download's bar and Cancel while installing, else its button
 *  and the website's download when the view offers them. */
export function UpdateInstall({ view, onInstall, onCancel }: UpdateInstallProps) {
  if (view.share !== undefined)
    return (
      <>
        <ProgressBar share={view.share} label="Update download" className="update-bar" />
        <div className="banner-actions">
          <button className="btn btn-sm" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </>
    );
  return (
    <div className="banner-actions">
      {view.action && (
        <button className="btn btn-primary btn-sm" type="button" onClick={onInstall}>
          {view.action}
        </button>
      )}
      {view.download && <DownloadLatest />}
    </div>
  );
}
