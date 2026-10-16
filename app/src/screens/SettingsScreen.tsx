import { useState } from "react";

import { siteLogins, type BrowserChoice, type GeneralSettings, type SiteLogins } from "../api/tauri";
import { BrowserList } from "../components/BrowserList";
import { LanguagePicker } from "../components/LanguagePicker";
import { Switch } from "../components/Switch";
import { useLoaded } from "../hooks/useLoaded";
import { DEFAULT_LANGUAGE, type LanguageCode } from "../job/languages";
import { APP_NAME, sentence } from "../job/messages";

/** The Settings tabs. Word lists come with #18, Licence with #54. */
type Tab = "general" | "privacy";

/** The tabs, in order. */
const TABS: readonly { id: Tab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "privacy", label: "Privacy" },
];

/** Props of {@link SettingsScreen}. */
interface Props {
  /** The installed browsers and the chosen one, as Rust has them; null outside the app. */
  choice: BrowserChoice | null;
  /** Asks Rust to save `id` as the chosen browser. */
  onChooseBrowser: (id: string) => void;
  /** The default language and output folder, as Rust has them; null if they could not be read. */
  general: GeneralSettings | null;
  /** Asks Rust to save `code` as the default transcript language. */
  onChooseLanguage: (code: LanguageCode) => void;
  /** Has Rust ask for a folder for transcripts; resolves to Rust's reason if refused. */
  onChooseFolder: () => Promise<string | undefined>;
  /** Asks Rust to save whether the downloaded recording is kept. */
  onKeepMedia: (keep: boolean) => void;
  /** Asks Rust to save whether a dropped cookies.txt is deleted after use. */
  onDeleteDropped: (remove: boolean) => void;
}

/** Settings, in tabs. It shows what Rust sends and sends every change to Rust. */
export function SettingsScreen(props: Props) {
  const [tab, setTab] = useState<Tab>("general");
  return (
    <section className="settings">
      <h1 className="t-title">Settings</h1>
      <div className="tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button
            className="tab"
            type="button"
            role="tab"
            key={t.id}
            aria-selected={t.id === tab}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === "general" ? <GeneralTab {...props} /> : <PrivacyTab browser={chosenName(props.choice)} />}
      </div>
    </section>
  );
}

/** The browser used for logins, the default language, and where transcripts go. */
function GeneralTab(props: Props) {
  const { choice, onChooseBrowser, general, onChooseLanguage, onChooseFolder, onKeepMedia, onDeleteDropped } = props;
  const logins = useLoaded(SITE_LOGINS, siteLogins);
  const [folderProblem, setFolderProblem] = useState<string>();
  const changeFolder = () => {
    setFolderProblem(undefined);
    void onChooseFolder().then(setFolderProblem);
  };
  return (
    <div className="settings-general">
      <section className="card settings-browsers">
        <h2 className="settings-h">Browser used for logins</h2>
        <p className="t-cap">
          {APP_NAME} reads the login for a lecture's site from this browser first.
          {logins?.site && ` Last site: ${logins.site}.`}
        </p>
        <BrowserList
          legend="Installed browsers"
          browsers={choice?.browsers ?? []}
          picked={choice?.chosen ?? ""}
          onPick={onChooseBrowser}
          noteFor={(id) => loginNote(logins, id)}
        />
      </section>
      <div className="settings-side">
        <div>
          <span className="label">Default transcript language</span>
          <LanguagePicker
            label="Default transcript language"
            value={general?.language ?? DEFAULT_LANGUAGE}
            onChange={onChooseLanguage}
          />
        </div>
        {general && (
          <div>
            <span className="label">Output folder</span>
            <div className="settings-folder-row">
              <div className="field code settings-folder">{general.outputFolder}</div>
              <button className="btn" type="button" onClick={changeFolder}>
                Change
              </button>
            </div>
            {folderProblem && (
              <p className="t-cap settings-problem" role="alert">
                {sentence(folderProblem)}
              </p>
            )}
          </div>
        )}
        {general && (
          <Switch
            on={general.keepMedia}
            onChange={onKeepMedia}
            label="Keep the downloaded media"
            note={
              general.keepMedia
                ? `On. ${APP_NAME} keeps the recording next to the transcript, with the same name.`
                : `Off. ${APP_NAME} deletes the video and audio after it saves the transcript.`
            }
          />
        )}
        {general && (
          <Switch
            on={general.deleteDropped === true}
            onChange={onDeleteDropped}
            label="Delete a dropped cookies.txt after use"
            note={
              general.deleteDropped === null
                ? `${APP_NAME} asks the first time you drop one.`
                : general.deleteDropped
                  ? `On. ${APP_NAME} deletes it permanently once the lecture is downloaded.`
                  : `Off. ${APP_NAME} leaves the file where it is.`
            }
          />
        )}
        <p className="t-cap">Settings are saved on this computer only.</p>
      </div>
    </div>
  );
}

/** What Lectern reads, what it never sends, and when it goes online, as the app does today. */
function PrivacyTab({ browser }: { browser: string }) {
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
        items={["Download your lecture from your university's site.", "Download the speech model, once."]}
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

/** The one thing the General tab loads besides the settings; any stable value works as the key. */
const SITE_LOGINS = "siteLogins";

/** Whether browser `id` has a login for the last site, once Rust has said; nothing before the first job. */
function loginNote(logins: SiteLogins | null | undefined, id: string): string | undefined {
  if (!logins?.site) return undefined;
  return logins.loggedIn.includes(id) ? `Login found for ${logins.site}` : `No login for ${logins.site}`;
}

/** The chosen browser's name, or "your browser" when none is chosen. */
function chosenName(choice: BrowserChoice | null): string {
  return choice?.browsers.find((b) => b.id === choice.chosen)?.name ?? "your browser";
}
