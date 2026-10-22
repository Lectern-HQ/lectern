import { UpdateInstall } from "../../components/UpdateInstall";
import type { Updates } from "../../hooks/useUpdate";
import { APP_NAME } from "../../job/messages";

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
        <div className="t-cap">
          <UpdateInstall updates={updates} note={`${APP_NAME} ${status.version} is available.`} />
        </div>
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
