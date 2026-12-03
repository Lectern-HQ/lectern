import type { BrowserChoice } from "../../api/tauri";
import { chosenBrowser } from "../../job/browsers";
import { APP_NAME } from "../../job/messages";
import { computerName, onWindows } from "../../job/platform";
import { SavedHere } from "./SavedHere";

/** Props of {@link PrivacyTab}. */
interface Props {
  /** The chosen browser and the installed ones. */
  choice: BrowserChoice | null;
}

/** What Lectern reads and what it never sends, as the app does today. */
export function PrivacyTab({ choice }: Props) {
  const browser = chosenBrowser(choice) ?? "your browser";
  const inside = choice?.browsers.find((b) => b.id === choice.chosen)?.inside === true;
  return (
    <div className="settings-privacy">
      <div className="privacy-row">
        <PrivacyList
          title={`What ${APP_NAME} reads`}
          items={[
            "The link you paste.",
            "When you paste it, which browsers have a login for its site, not the login itself.",
            ...(inside ? [] : [`When you transcribe, the login for that site only, from ${browser}, into a private file deleted right after the download.`]),
            INSIDE,
            "The name of the last lecture site.",
            "The folders your transcripts were saved in, to list them in History.",
            "Your licence key, checked on this computer.",
            licenceRecordLine(),
          ]}
        />
        <PrivacyList
          title={`What ${APP_NAME} never sends`}
          items={[
            "Your passwords.",
            "Your logins, to anyone but the lecture's own site.",
            "The recording, the audio or the transcript.",
            "Anything about you, apart from your key's licence id: sent with this Mac's random id once when you enter the key or say Activate for a key the website opened in Lectern (or, for a key saved before Lectern activated keys, once when it next opens) and when you remove it, and alone to renew your plan. Only Your Macs, on the Licence tab, sends the key itself, which holds your email, to list and free your Macs; the licence service keeps nothing of it.",
          ]}
        />
      </div>
      <SavedHere />
    </div>
  );
}

/** The login made inside the app, used where the browser's login is not (always for a
 *  Chromium browser on Windows, and when reading the browser fails). */
const INSIDE = `When ${APP_NAME} does not or cannot read your browser's login, the login you make inside ${APP_NAME}, only for the lecture's site, kept in ${APP_NAME}'s own store until you sign out.`;

/** Where the free lectures used and this computer's random id are kept: the Keychain on
 *  macOS, Windows Credential Manager on Windows (`licence/vault.rs`). */
function licenceRecordLine(): string {
  const kept = onWindows() ? "in Windows Credential Manager for your account" : "in your Keychain";
  return `How many free lectures you used, the latest date it saw and a random id for this ${computerName()}, kept ${kept}.`;
}

/** One titled list on the Privacy tab. */
function PrivacyList({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="card privacy-list">
      <h2 className="settings-h">{title}</h2>
      <ul className="t-small text2">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
