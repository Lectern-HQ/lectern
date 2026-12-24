import { useState } from "react";

import { Button } from "../components/Button";
import { LinkOutcomeNotice } from "../components/LicenceLink";
import { KeychainNotice, LicenceNotice } from "../components/LicenceNotice";
import { Notice } from "../components/Notice";
import { UpdateNotice } from "../components/UpdateNotice";
import type { AppState } from "../hooks/useApp";
import type { LoginBrowser } from "../hooks/useLoginBrowser";
import { transcribing } from "../hooks/useQueue";
import { needsVault } from "../job/licence";
import { APP_NAME, sentence } from "../job/messages";
import type { Top } from "../job/queue";

/** Props of {@link HomeNotices}. */
interface Props {
  /** The app's state. */
  app: AppState;
  /** Whether a browser's login is read, and whether to say that this changed. */
  browser: LoginBrowser;
  /** Called once the user chose which login applies. */
  onLoginChanged: () => void;
  /** What the top of the home page is about. */
  top: Top;
}

/** The one notice above the link: the first of these that has something to say. The one that
 *  keeps lectures from being transcribed comes first, then what the user just did. While the page
 *  is about lectures, the rest can wait. */
export function HomeNotices({ app, browser, onLoginChanged, top }: Props) {
  const { licence, link, updates, views } = app;
  // The top already says why no plan covers the lecture.
  const saidAbove = top.kind === "problem" && top.failure.kind === "noPlan";
  if (needsVault(licence.licence) && !saidAbove) {
    return <KeychainNotice licence={licence} onEnterKey={views.openKeyEntry} />;
  }
  if (link.outcome) return <LinkOutcomeNotice link={link} />;
  if (updates.progress || updates.problem) return <UpdateNotice updates={updates} waits={transcribing(app.lectures)} />;
  if (top.kind !== "form") return null;
  if (browser.login?.noticeDue) {
    return <LoginNotice browser={browser} onChanged={onLoginChanged} onChooseBrowser={views.openBrowserSettings} />;
  }
  return <LicenceNotice licence={licence} onOpenSettings={views.openLicenceSettings} />;
}

/** Props of {@link LoginNotice}. */
interface LoginNoticeProps {
  /** Answers the notice. */
  browser: LoginBrowser;
  /** Called once Rust saved the answer. */
  onChanged: () => void;
  /** Goes to Settings, where the browser is chosen. */
  onChooseBrowser: () => void;
}

/** After an update: the login is now made inside the app, unless the user keeps their browser's. */
function LoginNotice({ browser, onChanged, onChooseBrowser }: LoginNoticeProps) {
  const [problem, setProblem] = useState<string>();
  /** Saves the answer, then calls `then`; the notice stays, and says why, if Rust could not. */
  const answer = async (useBrowser: boolean, then?: () => void) => {
    const refused = await browser.turn(useBrowser);
    if (refused !== undefined) return setProblem(sentence(refused));
    onChanged();
    then?.();
  };
  const actions = (
    <>
      <Button tone="primary" onClick={() => void answer(false)}>
        OK
      </Button>
      <Button onClick={() => void answer(true, onChooseBrowser)}>Keep using my browser</Button>
    </>
  );
  return (
    <Notice title="Logging in is simpler now" actions={actions}>
      Log in to your lecture site once inside {APP_NAME}. It no longer reads your browser.
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </Notice>
  );
}
