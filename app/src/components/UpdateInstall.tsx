import type { UpdateView } from "../job/updateView";
import { ProgressBar } from "./ProgressBar";

/** Under an update's message: the download's bar while installing, else its button. */
export function UpdateInstall({ view, onInstall }: { view: UpdateView; onInstall: () => void }) {
  if (view.share !== undefined)
    return <ProgressBar share={view.share} label="Update download" className="update-bar" />;
  return (
    <div className="banner-actions">
      <button className="btn btn-primary btn-sm" type="button" onClick={onInstall}>
        {view.action}
      </button>
    </div>
  );
}
