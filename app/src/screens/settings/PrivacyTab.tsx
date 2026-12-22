import type { BrowserChoice } from "../../api/tauri";
import { chosenBrowser } from "../../job/browsers";
import { APP_NAME } from "../../job/messages";
import { onWindows } from "../../job/platform";
import { SavedHere } from "./SavedHere";

/** Props of {@link PrivacyTab}. */
interface Props {
  /** The chosen browser and the installed ones. */
  choice: BrowserChoice | null;
}

/** What Lectern reads, keeps and sends, as the app does today. */
export function PrivacyTab({ choice }: Props) {
  return (
    <div className="settings-privacy">
      <div className="privacy-row">
        <PrivacyList title={`What ${APP_NAME} reads and keeps`} items={readsAndKeeps(choice)} />
        <PrivacyList title={`What ${APP_NAME} sends`} items={SENDS} />
      </div>
      <SavedHere />
    </div>
  );
}

/** What Lectern reads and keeps on this computer. The browser's login has no line where the
 *  login made inside the app always replaces it (a Chromium browser on Windows). */
function readsAndKeeps(choice: BrowserChoice | null): string[] {
  const browser = chosenBrowser(choice) ?? "your browser";
  const inside = choice?.browsers.find((b) => b.id === choice.chosen)?.inside === true;
  return [
    "The link you paste.",
    "Which browsers have a login for the lecture's site, not the login itself.",
    ...(inside ? [] : [`When you transcribe, the login for that site only, from ${browser}, into a private file deleted right after the download.`]),
    `When ${APP_NAME} does not or cannot read your browser's login, the login you make inside ${APP_NAME}, for the lecture's site only.`,
    `A login you make inside ${APP_NAME} is kept on this computer until you sign out. So is the login page's own login.`,
    `Sign out clears every login made inside ${APP_NAME}.`,
    "The name of the last lecture site.",
    "The folders your transcripts were saved in, to list them in History.",
    "Your licence key, which holds your email, saved on this computer.",
    licenceRecordLine(),
    "The licence id and dates of your newest key, kept there too, even after you remove the key.",
  ];
}

/** What Lectern sends, and what the licence service keeps of it. */
const SENDS: readonly string[] = [
  "Never your passwords.",
  "Never the recording, the audio or the transcript.",
  "Your logins go only to the sites they belong to.",
  "The speech model is downloaded once from huggingface.co. Nothing about your lectures is sent.",
  `When it opens, ${APP_NAME} looks for an update at lecternstudy.com. Nothing about you is sent.`,
  "Activating a key sends its licence id and this computer's random id.",
  `If this computer is not counted yet, ${APP_NAME} sends the same two ids when it opens.`,
  "Removing or replacing a key sends its licence id and this computer's random id.",
  "Renewing your plan sends the licence id alone.",
  "Opening the Licence tab with a key saved sends the key, which holds your email, to list your computers.",
  "Removing another computer there sends the key and that computer's random id.",
  "The licence service keeps the licence id, the random ids and the dates, to count your computers.",
  "The licence service does not keep the key or your email.",
];

/** Where the free lectures used and this computer's random id are kept: the Keychain on
 *  macOS, Windows Credential Manager on Windows (`licence/vault.rs`). */
function licenceRecordLine(): string {
  const kept = onWindows() ? "in Windows Credential Manager for your account" : "in your Keychain";
  return `How many free lectures you used, the latest date it saw and a random id for this computer, kept ${kept}.`;
}

/** One titled list on the Privacy tab. */
function PrivacyList({ title, items }: { title: string; items: readonly string[] }) {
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
