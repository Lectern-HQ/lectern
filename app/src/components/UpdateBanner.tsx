import type { Updates } from "../hooks/useUpdate";
import { APP_NAME } from "../job/messages";
import { Banner } from "./Banner";
import { DownloadProgress } from "./DownloadProgress";

/** On the main screen when a newer version is published: install it now, with its download's
 *  progress, or why it failed. Nothing otherwise. */
export function UpdateBanner({ updates }: { updates: Updates }) {
  const { status, progress, problem, install } = updates;
  if (status?.kind !== "available") return null;
  return (
    <div className="screen-col">
      <Banner tone="info" icon="download" title={`${APP_NAME} ${status.version} is available`}>
        {progress ? (
          <DownloadProgress progress={progress} label="Update" />
        ) : (
          <>
            {problem ?? `${APP_NAME} restarts with the new version when it is installed.`}
            <div className="banner-actions">
              <button className="btn btn-primary btn-sm" type="button" onClick={install}>
                Install and restart
              </button>
            </div>
          </>
        )}
      </Banner>
    </div>
  );
}
