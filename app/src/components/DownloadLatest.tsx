import { openPlanPage } from "../api/tauri";
import { SITE } from "../job/updateView";
import { Button } from "./Button";

/** Opens the website's download section in the browser, for a copy that cannot update itself or
 *  misses a part. `primary` where it is the main way on. */
export function DownloadLatest({ primary = false }: { primary?: boolean }) {
  return (
    <Button tone={primary ? "primary" : "outline"} onClick={() => void openPlanPage("download").catch(() => undefined)}>
      Download from {SITE}
    </Button>
  );
}
