import { openPlanPage } from "../api/tauri";

/** Opens the website's download section in the browser, for a copy that cannot update itself. */
export function DownloadLatest() {
  return (
    <button className="btn btn-sm" type="button" onClick={() => void openPlanPage("download").catch(() => undefined)}>
      Download from lecternstudy.com
    </button>
  );
}
