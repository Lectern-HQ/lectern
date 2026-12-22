import { useState } from "react";

import type { MacRow, MacsView } from "../../api/tauri";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useMacs } from "../../hooks/useMacs";
import { freeMacBody, freesLine, macLine, macsTitle } from "../../job/licence";

/** The computers the saved key is active on, as the licence service lists them, with Free on
 *  each other computer (asked first) and Refresh. Rust marks this computer, which Remove key frees. */
export function YourMacs() {
  const { macs, error, busy, refresh, free } = useMacs();
  const [freeing, setFreeing] = useState<MacRow | null>(null);
  return (
    <section className="card your-macs" aria-label="Your computers" aria-busy={busy}>
      <div className="between">
        <h2 className="settings-h">{macsTitle(macs)}</h2>
        <button className="btn btn-sm btn-quiet" type="button" onClick={refresh} disabled={busy}>
          Refresh
        </button>
      </div>
      {!macs && busy && (
        <p className="t-cap quiet-line" role="status">
          <span className="spin spin-sm" aria-hidden="true" /> Loading your computers
        </p>
      )}
      {macs && <MacList macs={macs} busy={busy} onFree={setFreeing} />}
      {error && (
        <p className="t-cap tone-err" role="alert">
          {error}
        </p>
      )}
      {freeing && (
        <ConfirmDialog
          title="Free this computer?"
          body={freeMacBody(freeing)}
          confirmLabel="Free computer"
          keepLabel="Keep it"
          onConfirm={() => {
            setFreeing(null);
            free(freeing.machineId);
          }}
          onKeep={() => setFreeing(null)}
        />
      )}
    </section>
  );
}

/** Props of {@link MacList}. */
interface ListProps {
  /** The computers as Rust sent them. */
  macs: MacsView;
  /** Whether Rust is asking the licence service: Free is off until it answers, and while no
   *  frees are left. */
  busy: boolean;
  /** Asks to free one other computer. */
  onFree: (mac: MacRow) => void;
}

/** One row per computer, newest first, then how many frees are left this year. */
function MacList({ macs, busy, onFree }: ListProps) {
  return (
    <>
      <ul className="mac-list">
        {macs.macs.map((mac) => (
          <li className="mac-row" key={mac.machineId}>
            <span className="t-small">{macLine(mac)}</span>
            {!mac.thisMac && (
              <button className="btn btn-sm" type="button" disabled={busy || macs.freesLeft === 0} onClick={() => onFree(mac)}>
                Free
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="t-cap">{freesLine(macs)}</p>
    </>
  );
}
