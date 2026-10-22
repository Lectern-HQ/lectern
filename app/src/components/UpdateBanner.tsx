import type { Updates } from "../hooks/useUpdate";
import { APP_NAME } from "../job/messages";
import { Banner } from "./Banner";
import { UpdateInstall } from "./UpdateInstall";

/** On the main screen when a newer version is published: install it now, with its download's
 *  progress, or why it failed. Nothing otherwise. */
export function UpdateBanner({ updates }: { updates: Updates }) {
  const { status } = updates;
  if (status?.kind !== "available") return null;
  return (
    <div className="screen-col">
      <Banner tone="info" icon="download" title={`${APP_NAME} ${status.version} is available`}>
        <UpdateInstall updates={updates} note={`${APP_NAME} restarts with the new version when it is installed.`} />
      </Banner>
    </div>
  );
}
