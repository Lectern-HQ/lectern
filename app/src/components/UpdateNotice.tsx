import type { Updates } from "../hooks/useUpdate";
import { percentOf } from "../job/units";
import { updateView } from "../job/updateView";
import { Notice } from "./Notice";
import { UpdateActions, UpdateTitle } from "./UpdateParts";

/** On the home page while a newer version is downloaded, or once that failed. That one is
 *  published is said by the header's button. */
export function UpdateNotice({ updates, waits }: { updates: Updates; waits: boolean }) {
  const { status, install, cancel } = updates;
  if (status?.kind !== "available") return null;
  const view = updateView(updates, status.version, waits);
  const downloading = view.share !== undefined;
  const actions = <UpdateActions view={view} tone="outline" onInstall={install} onCancel={cancel} />;
  return (
    <Notice title={<UpdateTitle view={view} />} actions={actions} alert={!downloading}>
      {downloading && `${percentOf(view.share ?? 0)}%. `}
      {view.body}
    </Notice>
  );
}
