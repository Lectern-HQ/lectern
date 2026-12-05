import { openPlanPage } from "../api/tauri";
import { SITE } from "../job/updateView";

/** Opens the website's download section in the browser, for a copy that cannot update itself. */
export function DownloadLatest() {
  return (
    <button className="btn btn-sm" type="button" onClick={() => void openPlanPage("download").catch(() => undefined)}>
      Download from {SITE}
    </button>
  );
}
