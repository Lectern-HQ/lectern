import { useState } from "react";

import type { BrowserChoice } from "../api/tauri";
import { StepCount } from "../components/StepCount";
import { APP_NAME } from "../job/messages";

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
        className="col"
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
        </div>
        <fieldset className="plain">
          <legend className="label">Installed browsers</legend>
          {choice.browsers.length === 0 ? (
            <p className="t-small text2">{APP_NAME} found no browser it can read on this computer.</p>
          ) : (
            <div className="bl">
              {choice.browsers.map((browser) => (
                <label className={`bi${browser.id === picked ? " on" : ""}`} key={browser.id}>
                  <input
                    type="radio"
                    name="browser"
                    value={browser.id}
                    checked={browser.id === picked}
                    onChange={() => setPicked(browser.id)}
                  />
                  <span className="bi-name">{browser.name}</span>
                  {browser.id === choice.guess && <span className="chip chip-accent">Best guess</span>}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div className="foot">
          <button className="btn btn-quiet" type="button" onClick={onBack}>
            Back
          </button>
          <button className="btn btn-primary btn-lg" type="submit" disabled={!picked}>
            Continue
          </button>
        </div>
      </form>
    </main>
  );
}
