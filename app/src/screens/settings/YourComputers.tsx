import { useRef, useState } from "react";

import type { MacRow, MacsView } from "../../api/tauri";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Loading } from "../../components/Loading";
import { BadNote, SettingRow } from "../../components/SettingRow";
import { TryAgain } from "../../components/TryAgain";
import { useComputers, type Computers } from "../../hooks/useComputers";
import { activatedLine, computersLine, removeComputerBody } from "../../job/licence";
import { formatDay } from "../../job/units";

/** The name of this part of Settings. */
const TITLE = "Your computers";

/** The computers the saved key is active on, once the user asks: asking sends the key. Another
 *  one can be removed, after a question; removing the key removes this one. The group takes the
 *  focus when the button that had it goes. */
export function YourComputers() {
  const state = useComputers();
  const { computers, error, busy } = state;
  const [removing, setRemoving] = useState<MacRow | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const show = () => {
    group.current?.focus();
    state.show();
  };
  const remove = (computer: MacRow) => {
    setRemoving(null);
    void state.remove(computer.machineId).then(() => group.current?.focus());
  };
  return (
    <div className="computers" role="group" aria-label={TITLE} aria-busy={busy} tabIndex={-1} ref={group}>
      <SettingRow label={TITLE} note={<ComputersNote state={state} />}>
        {!computers && <ShowButton state={state} onShow={show} />}
      </SettingRow>
      {computers && error && (
        <p className="problem setting-problem" role="alert">
          {error}
        </p>
      )}
      {computers && <ComputerList computers={computers} busy={busy} onRemove={setRemoving} />}
      {removing && (
        <Dialog
          title="Remove this computer?"
          actions={[
            { label: "Keep it", onClick: () => setRemoving(null) },
            { label: "Remove", tone: "danger", onClick: () => remove(removing) },
          ]}
          onClose={() => setRemoving(null)}
        >
          {removeComputerBody(removing)}
        </Dialog>
      )}
    </div>
  );
}

/** The line under the title: how many computers are in use, why they could not be loaded, or
 *  what showing them sends. Nothing while they load. */
function ComputersNote({ state: { computers, error, busy } }: { state: Computers }) {
  if (computers) return computersLine(computers);
  if (error) return <BadNote>{error}</BadNote>;
  return busy ? null : "See where your key is active. This sends your key to our licence service.";
}

/** The button that asks for the computers, or the wait for them. */
function ShowButton({ state: { error, busy }, onShow }: { state: Computers; onShow: () => void }) {
  if (busy) return <Loading>Loading your computers…</Loading>;
  return error ? <TryAgain onClick={onShow} /> : <Button onClick={onShow}>Show your computers</Button>;
}

/** Props of {@link ComputerList}. */
interface ListProps {
  /** The computers as Rust sent them. */
  computers: MacsView;
  /** Whether Rust is asking the licence service: Remove is off until it answers. */
  busy: boolean;
  /** Asks to remove one other computer. */
  onRemove: (computer: MacRow) => void;
}

/** One row per computer, in Rust's order. Remove is off while none may be removed this year. */
function ComputerList({ computers, busy, onRemove }: ListProps) {
  return (
    <ul className="computer-list">
      {computers.macs.map((computer) => (
        <li key={computer.machineId}>
          <SettingRow label={computer.thisMac ? "This computer" : "Another computer"} note={activatedLine(computer)}>
            {!computer.thisMac && (
              <Button
                aria-label={`Remove the computer activated on ${formatDay(computer.activatedOn, true)}`}
                disabled={busy || computers.freesLeft === 0}
                onClick={() => onRemove(computer)}
              >
                Remove
              </Button>
            )}
          </SettingRow>
        </li>
      ))}
    </ul>
  );
}
