import type { BrowserOption } from "../api/tauri";
import { Banner } from "../components/Banner";
import { Icon } from "../components/Icons";
import { NumberedSteps } from "../components/NumberedSteps";
import { OpenAccessSettings } from "../components/OpenAccessSettings";
import { StepCount } from "../components/StepCount";
import { APP_NAME, PHRASES, sentence } from "../job/messages";

/** Props of {@link AccessScreen}. */
interface Props {
  /** The browser the user chose; it needs the Keychain, Full Disk Access, or both. */
  browser: BrowserOption;
  /** Called when the user goes on. */
  onContinue: () => void;
  /** Called when the user goes back to choose another browser: Back and Choose another
   *  browser both lead to the browser list. */
  onBack: () => void;
}

/** The first run's third step: what macOS will ask before Lectern can read the chosen
 *  browser's login, said before it happens so it does not look like Lectern asking. */
export function AccessScreen({ browser, onContinue, onBack }: Props) {
  const { name, keychain, fullDiskAccess } = browser;
  return (
    <main className="page access-page">
      <div className="access">
        <div className="col access-text">
          <StepCount step="access" />
          {fullDiskAccess && <FullDiskAccessText browser={name} />}
          {keychain && <KeychainText browser={name} />}
          <div className="foot">
            <button className="btn btn-quiet" type="button" onClick={onBack}>
              Back
            </button>
            <div className="foot-actions">
              {fullDiskAccess && (
                <button className="btn" type="button" onClick={onBack}>
                  Choose another browser
                </button>
              )}
              <button className="btn btn-primary foot-next-sm" type="button" autoFocus onClick={onContinue}>
                Continue
              </button>
            </div>
          </div>
        </div>
        {keychain && <KeychainDrawing />}
      </div>
    </main>
  );
}

/** What happens at the first transcription with a Chromium browser on macOS. */
function KeychainText({ browser }: { browser: string }) {
  return (
    <>
      <h1 className="t-title page-title">macOS will ask for permission</h1>
      <NumberedSteps
        steps={[
          `When you first transcribe, macOS asks whether ${APP_NAME} may use the key ${browser} keeps for your logins.`,
          `It may ask for your Mac password. That dialog comes from macOS, not from ${APP_NAME}. ${APP_NAME} never sees your password.`,
          <>
            Click <b>Always Allow</b>, so it does not ask every time.
          </>,
        ]}
      />
    </>
  );
}

/** What turning on Full Disk Access means, said plainly, and how to do it. */
function FullDiskAccessText({ browser }: { browser: string }) {
  return (
    <>
      <h1 className="t-title page-title">{`${browser} needs Full Disk Access`}</h1>
      <Banner tone="info" icon="info" title="What this allows">
        {FULL_DISK_ACCESS_ALLOWS}
      </Banner>
      <NumberedSteps
        steps={[
          <>
            Open <b>System Settings</b>, then <b>Privacy &amp; Security</b>, then <b>Full Disk Access</b>.
          </>,
          <>
            Turn on <b>{APP_NAME}</b>.
          </>,
          `Quit ${APP_NAME} and open it again.`,
        ]}
      />
      <p className="t-small text2 access-list-note">
        {`If ${APP_NAME} is not in the list, click + and choose ${APP_NAME} in Applications.`}
      </p>
      <div className="access-settings">
        <OpenAccessSettings />
      </div>
      <p className="t-small text2 access-list-note">
        {`Another browser is the simpler choice. ${APP_NAME} can read its login without this permission.`}
      </p>
    </>
  );
}

/** "Full Disk Access lets an app read ...": the shared phrase said as a sentence of its own, so
 *  its words stay written once (failures.json says it inside a sentence, with ", which"). */
const FULL_DISK_ACCESS_ALLOWS = sentence(PHRASES.fullDiskAccess.replace(", which", ""));

/** A drawing of the macOS Keychain dialog, with Always Allow marked. Not a real dialog. */
function KeychainDrawing() {
  return (
    <figure className="access-drawing">
      <figcaption className="chip">Example of the macOS dialog</figcaption>
      <div
        className="macdlg"
        role="img"
        aria-label="Drawing of the macOS dialog: a message, a password field, and the buttons Deny, Allow and Always Allow. Always Allow is marked."
      >
        <div className="macdlg-message macdlg-part">
          <MarkNumber n={1} />
          <span className="macdlg-icon">
            <Icon name="lock" />
          </span>
          <span>
            <b>{APP_NAME} wants to use your confidential information stored in your keychain.</b> To allow this, enter
            the "login" keychain password.
          </span>
        </div>
        <div className="macdlg-part">
          <MarkNumber n={2} />
          <div className="mfield">
            {Array.from({ length: 8 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </div>
        <div className="macdlg-buttons macdlg-part">
          <MarkNumber n={3} />
          <span className="mbtn">Deny</span>
          <span className="mbtn">Allow</span>
          <span className="mbtn pick">Always Allow</span>
        </div>
      </div>
      <p className="t-cap access-note">
        Drawn by macOS, not by {APP_NAME}. The number 2 appears only if macOS asks for your Mac password.
      </p>
    </figure>
  );
}

/** The step number beside a part of the drawing, matching the numbered steps. */
function MarkNumber({ n }: { n: number }) {
  return (
    <span className="num macdlg-num" aria-hidden="true">
      {n}
    </span>
  );
}
