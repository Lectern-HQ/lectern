import { useState } from "react";

import { openFullDiskAccessSettings } from "../api/tauri";
import { Button } from "./Button";

/** The line shown when System Settings could not be opened, so the click is never lost. */
const NOT_OPENED = "System Settings did not open. Open it from the Apple menu, then follow the steps above.";

/** Open System Settings: Rust opens it on Privacy & Security, Full Disk Access, as other Mac
 *  apps do. If it cannot, a short line says what to do instead. */
export function OpenAccessSettings() {
  const [failed, setFailed] = useState(false);
  const open = () => {
    setFailed(false);
    openFullDiskAccessSettings().catch(() => setFailed(true));
  };
  return (
    <>
      <Button onClick={open}>Open System Settings</Button>
      {failed && (
        <p className="t-small text2 open-settings-failed" role="status">
          {NOT_OPENED}
        </p>
      )}
    </>
  );
}
