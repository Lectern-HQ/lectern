import type { BrowserChoice } from "../../api/tauri";
import { APP_NAME } from "../../job/messages";

/** What Lectern reads, what it never sends, and when it goes online, as the app does today. */
export function PrivacyTab({ choice, updatesOn }: { choice: BrowserChoice | null; updatesOn?: boolean }) {
  const browser = chosenName(choice);
  return (
    <div className="settings-privacy">
      <div className="privacy-row">
        <PrivacyList
          title={`What ${APP_NAME} reads`}
          items={[
            "The link you paste.",
            "The name of the last lecture site you used (not the link), to show here which browsers have a login for it.",
            "A cookies.txt you drop: only the lecture site's cookies, when you transcribe.",
            "When you paste it: which browsers have a login for its site. Not the login itself.",
            `When you transcribe: the login for that site only, from ${browser}. It goes into a private file that is deleted right after the download.`,
          ]}
        />
        <PrivacyList
          title={`What ${APP_NAME} never sends`}
          items={[
            `Your passwords. ${APP_NAME} never sees them.`,
            "Your logins, to anyone but the lecture's own site.",
            "The recording, the audio or the transcript.",
            "What you study, or when.",
          ]}
        />
      </div>
      <PrivacyList
        title={`${APP_NAME} goes online only to`}
        items={[
          "Download your lecture from your university's site.",
          "Download the speech model, once.",
          ...(updatesOn ? [`Check for a new version of ${APP_NAME}, with nothing that identifies you.`] : []),
        ]}
      />
    </div>
  );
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

/** The chosen browser's name, or "your browser" when none is chosen. */
function chosenName(choice: BrowserChoice | null): string {
  return choice?.browsers.find((b) => b.id === choice.chosen)?.name ?? "your browser";
}
