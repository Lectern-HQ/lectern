import { useId } from "react";

import { APP_NAME } from "../job/messages";
import { onWindows } from "../job/platform";
import { SITE } from "../job/updateView";

/** What Lectern looks at, keeps and sends, as the Rust side does it. A line changes only with
 *  what the app does. */
export function PrivacyScreen() {
  const vault = onWindows() ? "Windows Credential Manager" : "your Keychain";
  return (
    <div className="privacy">
      <h1 className="page-title">Privacy</h1>
      <PrivacyList title="When you paste a link" items={[LINK_CHECK]} />
      <PrivacyList title="Your logins" items={LOGINS} />
      <PrivacyList title="Stays on your computer" items={staysHere(vault)} />
      <PrivacyList title="Sent to our licence service, once you have a key" items={sentForLicence(vault)} note={SERVICE_KEEPS} />
      <PrivacyList title="When you write to us" items={[FEEDBACK]} />
      <PrivacyList title="Downloads" items={DOWNLOADS} />
    </div>
  );
}

/** What a pasted link starts: the check of the login (`check_link`), which asks every browser
 *  at once when it asks any. */
const LINK_CHECK = `${APP_NAME} checks if you are logged in to that site inside ${APP_NAME}. If you turned on a browser's login, it also looks for which browsers on this computer have a login for that site, without reading the login itself.`;

/** Which logins are read or kept, and where they go. */
const LOGINS: readonly string[] = [
  `A login you make inside ${APP_NAME}. You log in on the site's own login page, and ${APP_NAME} keeps the login, and the login page's own, on this computer until you sign out.`,
  `Only if you turn on a browser's login in Settings: your login for that site, read when you transcribe. It goes only to that site, and ${APP_NAME}'s copy is deleted right after the download.`,
  `${APP_NAME} does not keep your passwords. One you type in the login window goes to the site's login page, and ${APP_NAME} never sees the ones in your browser.`,
];

/** What is kept on this computer; `vault` is where the licence's record is (`licence/vault.rs`). */
function staysHere(vault: string): string[] {
  return [
    "Your recordings, audio and transcripts.",
    "The folders your transcripts were saved in, to list them for you.",
    "The name of the last lecture site, and the links waiting in your list, until each one is done, skipped or removed.",
    `How many free lectures you used and the latest date ${APP_NAME} saw, kept in ${vault}.`,
    "Your licence key, which holds your email. It is sent only as described below.",
    `The licence id and dates of your newest key, even after you remove it, kept in ${vault}.`,
  ];
}

/** What the licence service keeps. */
const SERVICE_KEEPS = "The service keeps the licence id, the random ids and the dates, to count your computers.";

/** What the licence service is sent; `vault` as in {@link staysHere}. */
function sentForLicence(vault: string): string[] {
  return [
    `Your licence id and a random id for this computer, when a key is added, replaced or removed, or each time ${APP_NAME} opens until the key is counted. The random id is kept in ${vault}.`,
    "Your licence id alone, to renew your plan.",
    "Your key, which holds your email, when you show your computers or remove another one, with the random id of the one you remove. The service does not keep your key.",
  ];
}

/** What Write to us in Settings puts in the email (`commands/feedback.rs`). */
const FEEDBACK = `${APP_NAME} opens an email in your own mail app, with its version and your system in the subject. Nothing is sent until you send it.`;

/** What is asked of other servers. */
const DOWNLOADS: readonly string[] = [
  "The speech model is downloaded once from huggingface.co. Nothing about your lectures is sent.",
  `${APP_NAME} looks for updates at ${SITE} when it opens and when you ask. This sends nothing that identifies you.`,
];

/** Props of {@link PrivacyList}. */
interface ListProps {
  /** What the list is about, also its name for screen readers. */
  title: string;
  /** Its lines. */
  items: readonly string[];
  /** A line under the list. */
  note?: string;
}

/** One titled list on the Privacy page. */
function PrivacyList({ title, items, note }: ListProps) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {note && <p>{note}</p>}
    </section>
  );
}
