import { UpdateInstall } from "../../components/UpdateInstall";
import type { Updates } from "../../hooks/useUpdate";
import { APP_NAME } from "../../job/messages";
import { updateView } from "../../job/updateView";

/** Checking for a newer version by hand, and what the last check found. Nothing while
 *  updates are not set up, since then nothing is ever checked. */
export function UpdatesCard({ updates }: { updates: Updates }) {
  const { status, check } = updates;
  if (status?.kind === "notSetUp") return null;
  return (
    <section className="card settings-card" aria-label="Updates">
      <h2 className="settings-h">Updates</h2>
      <p className="t-cap">Check for a new version of {APP_NAME}, with nothing that identifies you.</p>
      {status?.kind === "available" ? (
        <AvailableVersion updates={updates} version={status.version} />
      ) : (
        <div>
          <button className="btn btn-sm" type="button" onClick={check} disabled={status === undefined}>
            {status === undefined ? "Checking" : "Check for updates"}
          </button>
          {status && <p className="t-cap settings-result">{APP_NAME} is up to date.</p>}
          {status === null && <p className="t-cap settings-result">The check did not work. Try again later.</p>}
        </div>
      )}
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
