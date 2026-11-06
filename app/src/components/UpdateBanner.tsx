import type { Updates } from "../hooks/useUpdate";
import { updateView } from "../job/updateView";
import { Banner } from "./Banner";
import { UpdateInstall } from "./UpdateInstall";

/** On the main screen when a newer version is published: install it now, its download's
 *  progress, or that it failed, with Retry. Nothing otherwise. */
export function UpdateBanner({ updates }: { updates: Updates }) {
  const { status, install, cancel } = updates;
  if (status?.kind !== "available") return null;
  const view = updateView(updates, status.version);
  return (
    <Banner tone={view.tone} icon={view.tone === "warn" ? "warning" : "download"} title={view.title}>
      {view.body}
      <UpdateInstall view={view} onInstall={install} onCancel={cancel} />
    </Banner>
  );
}
