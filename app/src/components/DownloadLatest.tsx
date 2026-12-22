import { openPlanPage } from "../api/tauri";
import { SITE } from "../job/updateView";
import { Button } from "./Button";

/** Opens the website's download section in the browser, for a copy that cannot update itself. */
export function DownloadLatest() {
  return (
    <Button onClick={() => void openPlanPage("download").catch(() => undefined)}>
      Download from {SITE}
    </Button>
  );
}
