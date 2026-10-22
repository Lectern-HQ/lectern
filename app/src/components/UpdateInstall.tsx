import type { Updates } from "../hooks/useUpdate";
import { DownloadProgress } from "./DownloadProgress";

/** Installing a published version: the download's progress once it runs, otherwise `note`
 *  (or why the last install failed) and Install and restart. */
export function UpdateInstall({ updates, note }: { updates: Updates; note: string }) {
  const { progress, problem, install } = updates;
  if (progress) return <DownloadProgress progress={progress} label="Update" />;
  return (
    <>
      {problem ?? note}
      <div className="banner-actions">
        <button className="btn btn-primary btn-sm" type="button" onClick={install}>
          Install and restart
        </button>
      </div>
    </>
  );
}
