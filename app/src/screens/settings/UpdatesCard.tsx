import { DownloadLatest } from "../../components/DownloadLatest";
import { UpdateInstall } from "../../components/UpdateInstall";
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
      <div className="quiet-line" role="status">
        {status === undefined && <span className="spin spin-sm" aria-hidden="true" />}
        <span>{checkMessage(status)}</span>
      </div>
      {status?.kind === "upToDate" && checkedAt && <p className="t-cap">{checkedLine(checkedAt, new Date())}</p>}
      {status?.kind === "available" && <AvailableVersion updates={updates} version={status.version} />}
      <div>
        <button className="btn btn-sm" type="button" onClick={check} disabled={status === undefined}>
          {checkLabel(status)}
        </button>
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

/** The published version, as the update banner words it: available, downloading, or failed. */
function AvailableVersion({ updates, version }: { updates: Updates; version: string }) {
  const view = updateView(updates, version);
  return (
    <div className="t-cap" role={view.tone === "warn" ? "alert" : undefined}>
      <span className="strong">{view.title}.</span> {view.body}
      <UpdateInstall view={view} onInstall={updates.install} onCancel={updates.cancel} />
    </div>
  );
}
