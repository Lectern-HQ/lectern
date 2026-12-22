import { useState } from "react";

import { Button } from "../components/Button";
import { LinkOutcomeNotice } from "../components/LicenceLink";
import { KeychainNotice, LicenceNotice } from "../components/LicenceNotice";
import { Notice } from "../components/Notice";
import { UpdateNotice } from "../components/UpdateNotice";
import type { AppState } from "../hooks/useApp";
import type { BrowserLoginChoice } from "../hooks/useBrowserLogin";
import { APP_NAME, sentence } from "../job/messages";

/** Props of {@link HomeNotices}. */
interface Props {
  /** The app's state. */
  app: AppState;
  /** Whether a browser's login is read, and whether to say that this changed. */
  browserLogin: BrowserLoginChoice;
  /** Called once the user chose which login applies. */
  onLoginChanged: () => void;
}

/** The one notice above the link: the first of these that has something to say. The one that
 *  keeps lectures from being transcribed comes first, then what the user just did. */
export function HomeNotices(props: Props) {
  return (
    <div className="home-notice">
      <FirstNotice {...props} />
    </div>
  );
}

/** Chooses the notice. */
function FirstNotice({ app, browserLogin, onLoginChanged }: Props) {
  const { licence, link, updates, views } = app;
  if (licence.licence?.keychainUnreadable) {
    return <KeychainNotice licence={licence} onEnterKey={views.openLicenceSettings} />;
  }
  if (link.outcome) return <LinkOutcomeNotice link={link} />;
  if (updates.progress || updates.problem) return <UpdateNotice updates={updates} />;
  if (browserLogin.noticeDue) {
    return <LoginNotice browserLogin={browserLogin} onChanged={onLoginChanged} onChooseBrowser={views.openBrowserSettings} />;
  }
  return <LicenceNotice licence={licence} onOpenSettings={views.openLicenceSettings} />;
}

/** Props of {@link LoginNotice}. */
interface LoginNoticeProps {
  /** Answers the notice. */
  browserLogin: BrowserLoginChoice;
  /** Called once Rust saved the answer. */
  onChanged: () => void;
  /** Goes to Settings, where the browser is chosen. */
  onChooseBrowser: () => void;
}

/** After an update: the login is now made inside the app, unless the user keeps their browser's. */
function LoginNotice({ browserLogin, onChanged, onChooseBrowser }: LoginNoticeProps) {
  const [problem, setProblem] = useState<string>();
  /** Saves the answer, then calls `then`; the notice stays, and says why, if Rust could not. */
  const answer = async (useBrowser: boolean, then?: () => void) => {
    const refused = await browserLogin.choose(useBrowser);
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
