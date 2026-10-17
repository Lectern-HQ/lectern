import type { ModelProgress } from "../api/tauri";
import { formatBytes } from "../job/units";
import { ProgressBar } from "./ProgressBar";

/** A download's bar, named `label` for screen readers, and "813 MB of 1.6 GB". */
export function DownloadProgress({ progress, label }: { progress: ModelProgress; label: string }) {
  return (
    <div className="setup-progress">
      <ProgressBar share={progress.total ? progress.done / progress.total : 0} label={label} />
      <div className="t-small strong mono">
        {formatBytes(progress.done)} of {formatBytes(progress.total)}
      </div>
    </div>
  );
}
