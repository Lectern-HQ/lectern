import { useState } from "react";

import { signOutInside } from "../../api/tauri";
import { Button } from "../../components/Button";
import { StatusLine } from "../../components/StatusLine";
import { APP_NAME } from "../../job/messages";

/** Signs out of the lecture sites logged in to inside the app: clears its own store. */
export function SignOutCard() {
  const [status, setStatus] = useState<string>();
  const signOut = () => {
    signOutInside().then(
      () => setStatus("Signed out. The next lecture asks you to log in again."),
      (error: unknown) => setStatus(`Could not sign out: ${String(error)}`),
    );
  };
  return (
    <section className="card settings-card" aria-label="Logins inside the app">
      <h2 className="settings-h">Logins inside {APP_NAME}</h2>
      <p className="t-cap">The lecture sites you logged in to inside {APP_NAME}, kept on this computer only.</p>
      <div className="actions">
        <Button onClick={signOut}>
          Sign out
        </Button>
      </div>
      <StatusLine text={status} />
    </section>
  );
}
