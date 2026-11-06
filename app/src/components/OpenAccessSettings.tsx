import { useState } from "react";

import { openFullDiskAccessSettings } from "../api/tauri";

/** The line shown when System Settings could not be opened, so the click is never lost. */
const NOT_OPENED = "System Settings did not open. Open it from the Apple menu, then follow the steps above.";

/** Props of {@link OpenAccessSettings}. */
interface Props {
  /** Whether the button is a small one, as in a banner. */
  small?: boolean;
}

/** Open System Settings: Rust opens it on Privacy & Security, Full Disk Access, as other Mac
 *  apps do. If it cannot, a short line says what to do instead. */
export function OpenAccessSettings({ small = false }: Props) {
  const [failed, setFailed] = useState(false);
  const open = () => {
    setFailed(false);
    openFullDiskAccessSettings().catch(() => setFailed(true));
  };
  return (
    <>
      <button className={small ? "btn btn-sm" : "btn"} type="button" onClick={open}>
        Open System Settings
      </button>
      {failed && (
        <p className="t-small text2 open-settings-failed" role="status">
          {NOT_OPENED}
        </p>
      )}
    </>
  );
}
