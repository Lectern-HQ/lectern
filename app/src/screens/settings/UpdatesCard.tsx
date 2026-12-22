import { Button } from "../../components/Button";
import { DownloadLatest } from "../../components/DownloadLatest";
import { Loading } from "../../components/Loading";
import { Notice } from "../../components/Notice";
import { UpdateActions, UpdateTitle } from "../../components/UpdateParts";
import type { Updates } from "../../hooks/useUpdate";
import { checkedLine, checkLabel, checkMessage, checkProblem, offersDownload, updateView } from "../../job/updateView";

/** This version, checking for a newer one by hand, and what the last check found: checking,
 *  up to date, a newer version, or failed. Nothing while updates are not set up, since then
 *  nothing is ever checked. */
export function UpdatesCard({ updates }: { updates: Updates }) {
  const { status, checkedAt, check } = updates;
  if (status?.kind === "notSetUp") return null;
  return (
    <section className="card settings-card" aria-label="Updates">
      <h2 className="settings-h">Updates</h2>
      {status === undefined ? <Loading>{checkMessage(status)}</Loading> : <p role="status">{checkMessage(status)}</p>}
      {status?.kind === "upToDate" && checkedAt && <p className="t-cap">{checkedLine(checkedAt, new Date())}</p>}
      {status?.kind === "available" && <AvailableVersion updates={updates} version={status.version} />}
      <div>
        <Button onClick={check} disabled={status === undefined}>
          {checkLabel(status)}
        </Button>
      </div>
      {offersDownload(checkProblem(status)) && (
        <div>
          <DownloadLatest />
        </div>
      )}
      <p className="t-cap">Checking sends nothing that identifies you.</p>
    </section>
  );
}

/** The published version, as the update notice words it: available, downloading, or failed. */
function AvailableVersion({ updates, version }: { updates: Updates; version: string }) {
  const view = updateView(updates, version);
  return (
    <Notice
      title={<UpdateTitle view={view} />}
      actions={<UpdateActions view={view} onInstall={updates.install} onCancel={updates.cancel} />}
      alert={view.tone === "warn"}
    >
      {view.body}
    </Notice>
  );
}
