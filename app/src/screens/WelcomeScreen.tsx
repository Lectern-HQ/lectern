import { StepCount } from "../components/StepCount";
import { APP_NAME, breakSkipped } from "../job/messages";

/** A made-up transcript drawn on the welcome screen's plane: lines with their time, and
 *  the skipped break (no time). */
const SAMPLE = [
  { at: "0:38:41", text: "The Mundell-Fleming model extends the IS-LM framework to an open economy." },
  { at: "0:39:36", text: "Let us start with a fixed exchange rate. If the government spends more, income rises." },
  { at: "", text: breakSkipped(17) },
  { at: "0:58:07", text: "Welcome back. Now the second case, a floating exchange rate." },
];

/** The first screen of the first run: what Lectern does, and that nothing leaves the computer. */
export function WelcomeScreen({ onStart }: { onStart: () => void }) {
  return (
    <div className="welcome">
      <main className="welcome-main">
        <div className="welcome-text">
          <svg className="welcome-mark" viewBox="0 0 48 48" role="img" aria-label={APP_NAME}>
            <path d="M4 12L44 28V42H4Z" />
          </svg>
          <h1 className="t-display">{APP_NAME} turns a recorded lecture into a clean transcript with timestamps.</h1>
          <div>
            <div className="strong welcome-promise">Everything stays on your computer.</div>
            <div className="text2">No account, no cloud. Nothing is uploaded.</div>
          </div>
        </div>
        <div className="foot-line">
          <button className="btn btn-primary btn-lg welcome-start" type="button" autoFocus onClick={onStart}>
            Get started
          </button>
          <StepCount step="welcome" />
        </div>
      </main>
      <aside className="plane" aria-hidden="true">
        {SAMPLE.map(({ at, text }) =>
          at ? (
            <div className="tr" key={text}>
              <span className="ts">{at}</span>
              <p>{text}</p>
            </div>
          ) : (
            <div className="brk" key={text}>
              {text}
            </div>
          ),
        )}
      </aside>
    </div>
  );
}
