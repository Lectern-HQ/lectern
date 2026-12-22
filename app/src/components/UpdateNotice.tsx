import type { Updates } from "../hooks/useUpdate";
import { updateView } from "../job/updateView";
import { Notice } from "./Notice";
import { UpdateActions, UpdateTitle } from "./UpdateParts";

/** On the home page when a newer version is published: install it now, its download's
 *  progress, or that it failed, with Retry. Nothing otherwise. */
export function UpdateNotice({ updates }: { updates: Updates }) {
  const { status, install, cancel } = updates;
  if (status?.kind !== "available") return null;
  const view = updateView(updates, status.version);
  return (
    <Notice
      title={<UpdateTitle view={view} />}
      actions={<UpdateActions view={view} onInstall={install} onCancel={cancel} />}
      alert={view.tone === "warn"}
    >
      {view.body}
    </Notice>
  );
}
