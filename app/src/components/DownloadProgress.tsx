import type { ModelProgress } from "../api/tauri";
import { formatBytes } from "../job/units";
import { ProgressBar } from "./ProgressBar";

/** The speech model download's bar and "813 MB of 1.6 GB". */
export function DownloadProgress({ progress }: { progress: ModelProgress }) {
  return (
    <div className="setup-progress">
      <ProgressBar share={progress.total ? progress.done / progress.total : 0} label="Speech model" />
      <div className="t-small strong mono">
        {formatBytes(progress.done)} of {formatBytes(progress.total)}
      </div>
    </div>
  );
}
