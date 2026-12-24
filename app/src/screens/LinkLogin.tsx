import type { ReactNode } from "react";

import type { LinkCheck } from "../api/tauri";
import { BrowserLoginLink } from "../components/BrowserLoginLink";
import { Button } from "../components/Button";
import { StatusTop } from "../components/StatusTop";
import type { Transcribe } from "../hooks/useTranscribe";
import { APP_NAME, phrase } from "../job/messages";

/** Props of {@link LogInStep} and {@link PermissionStep}. */
interface Props {
  /** The lecture's link, as `shownLink` gives it. */
  link: string;
  /** The ways on. */
  transcribe: Transcribe;
  /** The button that leaves for another link. */
  leave: ReactNode;
  /** Whether it is under a list of lectures. */
  under: boolean;
}

/** Before the first job on a site: the login window, or a browser's login where it does not work. */
export function LogInStep({ link, transcribe, leave, under, onUseBrowser }: Props & { onUseBrowser: () => void }) {
  const actions = (
    <>
      <Button tone="primary" onClick={transcribe.logIn}>
        Log in
      </Button>
      {leave}
    </>
  );
  return (
    <>
      <StatusTop link={link} title="Log in to your lecture site" actions={actions} under={under}>
        {APP_NAME} opens the site in a window of its own. You log in once, and {APP_NAME} keeps the login on this
        computer until you sign out.
      </StatusTop>
      <BrowserLoginLink onClick={onUseBrowser}>{phrase("windowFails")}</BrowserLoginLink>
    </>
  );
}

/** Before macOS asks for the key of the browser whose login is read: what it will ask, and the
 *  way that needs no permission. */
export function PermissionStep({ link, check, transcribe, leave, under }: Props & { check: LinkCheck | null | undefined }) {
  const login = check?.kind === "usable" && check.login.kind === "browserFound" ? check.login : undefined;
  const actions = (
    <>
      <Button tone="primary" onClick={transcribe.logInInstead}>
        Log in here
      </Button>
      <Button onClick={transcribe.goOn}>Continue</Button>
      {leave}
    </>
  );
  return (
    <StatusTop
      link={link}
      title="Your Mac will ask for permission"
      advice="Choose Always Allow, and it will not ask again."
      actions={actions}
      under={under}
    >
      macOS asks if {APP_NAME} may use the key {login?.browser ?? "your browser"} keeps for your logins, and may want
      your Mac password. That window comes from macOS, and {APP_NAME} never sees your password.
    </StatusTop>
  );
}
