import { useState } from "react";

import type { BrowserChoice } from "../api/tauri";
import { BrowserList } from "../components/BrowserList";
import { StepCount } from "../components/StepCount";
import { APP_NAME, phrase } from "../job/messages";
import { onWindows } from "../job/platform";

/** Props of {@link BrowserScreen}. */
interface Props {
  /** The installed browsers and the best guess. */
  choice: BrowserChoice;
  /** Called with the chosen browser's id when the user presses Continue. */
  onChoose: (id: string) => void;
  /** Called when the user goes back to the welcome screen. */
  onBack: () => void;
}

/** The first run's second step: which browser the user watches lectures in, with the best
 *  guess already selected so most users only press Continue. */
export function BrowserScreen({ choice, onChoose, onBack }: Props) {
  const [picked, setPicked] = useState(choice.chosen ?? choice.guess ?? "");

  return (
    <main className="page">
      <form
        className="col browser-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (picked) onChoose(picked);
        }}
      >
        <StepCount step="browser" />
        <div>
          <h1 className="t-title page-title">Which browser do you watch your lectures in?</h1>
          <p className="t-small text2 screen-sub">
            {APP_NAME} uses the login you already have there. You never type a password in {APP_NAME}.
          </p>
          {onWindows() && <p className="t-small text2 screen-sub">{phrase("windowsLogins")}</p>}
        </div>
        <BrowserList
          legend="Installed browsers"
          browsers={choice.browsers}
          picked={picked}
          onPick={setPicked}
          guess={choice.guess}
        />
        {choice.browsers.length > 0 && <div className="t-cap">You can change this later in Settings.</div>}
        <div className="foot">
          <button className="btn btn-quiet" type="button" onClick={onBack}>
            Back
          </button>
          <button className="btn btn-primary btn-lg foot-next" type="submit" disabled={!picked}>
            Continue
          </button>
        </div>
      </form>
    </main>
  );
}
