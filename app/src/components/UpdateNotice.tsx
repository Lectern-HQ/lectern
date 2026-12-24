import type { Updates } from "../hooks/useUpdate";
import { percentOf } from "../job/units";
import { updateView } from "../job/updateView";
import { Button } from "./Button";
import { DownloadLatest } from "./DownloadLatest";
import { Notice } from "./Notice";
import { UpdateTitle } from "./UpdateParts";

/** On the home page while a newer version is downloaded, or once that failed. That one is
 *  published is said by the header's button. */
export function UpdateNotice({ updates }: { updates: Updates }) {
  const { status, install, cancel } = updates;
  if (status?.kind !== "available") return null;
  const view = updateView(updates, status.version);
  const downloading = view.share !== undefined;
  const actions = downloading ? (
    <Button onClick={cancel}>Cancel</Button>
  ) : (
    <>
      {view.action && <Button onClick={install}>Try again</Button>}
      {view.download && <DownloadLatest />}
    </>
  );
  return (
    <Notice title={<UpdateTitle view={view} />} actions={actions} alert={!downloading}>
      {downloading && `${percentOf(view.share ?? 0)}%. `}
      {view.body}
    </Notice>
  );
}
