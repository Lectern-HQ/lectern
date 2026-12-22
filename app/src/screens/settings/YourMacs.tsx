import { useState } from "react";

import type { MacRow, MacsView } from "../../api/tauri";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Loading } from "../../components/Loading";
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
        <Button tone="quiet" onClick={refresh} disabled={busy}>
          Refresh
        </Button>
      </div>
      {!macs && busy && <Loading>Loading your computers</Loading>}
      {macs && <MacList macs={macs} busy={busy} onFree={setFreeing} />}
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      {freeing && (
        <Dialog
          title="Free this computer?"
          actions={[
            { label: "Keep it", onClick: () => setFreeing(null) },
            {
              label: "Free computer",
              tone: "danger",
              onClick: () => {
                setFreeing(null);
                free(freeing.machineId);
              },
            },
          ]}
          onClose={() => setFreeing(null)}
        >
          {freeMacBody(freeing)}
        </Dialog>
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
              <Button disabled={busy || macs.freesLeft === 0} onClick={() => onFree(mac)}>
                Free
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="t-cap">{freesLine(macs)}</p>
    </>
  );
}
