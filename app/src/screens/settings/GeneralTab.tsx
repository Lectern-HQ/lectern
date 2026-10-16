import type { GeneralSettings } from "../../api/tauri";
import { FolderField } from "../../components/FolderField";
import { LanguagePicker } from "../../components/LanguagePicker";
import { Switch } from "../../components/Switch";
import { DEFAULT_LANGUAGE } from "../../job/languages";
import { APP_NAME } from "../../job/messages";
import { BrowserSection } from "./BrowserSection";
import type { SettingsProps } from "./props";

/** The browser used for logins, the default language, where transcripts go, and what is
 *  kept after a job. */
export function GeneralTab(props: SettingsProps) {
  const { general } = props;
  return (
    <div className="settings-general">
      <BrowserSection choice={props.choice} onChoose={props.onChooseBrowser} />
      <div className="settings-side">
        <div>
          <span className="label">Default transcript language</span>
          <LanguagePicker
            label="Default transcript language"
            value={general?.language ?? DEFAULT_LANGUAGE}
            onChange={props.onChooseLanguage}
          />
        </div>
        {general && <FolderField folder={general.outputFolder} onChange={props.onChooseFolder} />}
        {general && (
          <Switch
            on={general.keepMedia}
            onChange={props.onKeepMedia}
            label="Keep the downloaded media"
            note={keepMediaNote(general)}
          />
        )}
        {general && (
          <Switch
            on={general.deleteDropped === true}
            onChange={props.onDeleteDropped}
            label="Delete a dropped cookies.txt after use"
            note={deleteDroppedNote(general)}
          />
        )}
        <p className="t-cap">Settings are saved on this computer only.</p>
      </div>
    </div>
  );
}

/** What keeping the downloaded media means, as it is set now. */
function keepMediaNote(general: GeneralSettings): string {
  return general.keepMedia
    ? `On. ${APP_NAME} keeps the recording next to the transcript, with the same name.`
    : `Off. ${APP_NAME} deletes the video and audio after it saves the transcript.`;
}

/** What deleting a dropped cookies.txt means, as it is set now, or that Lectern will ask. */
function deleteDroppedNote(general: GeneralSettings): string {
  if (general.deleteDropped === null) return `${APP_NAME} asks the first time you drop one.`;
  return general.deleteDropped
    ? `On. ${APP_NAME} deletes it permanently once the lecture is downloaded.`
    : `Off. ${APP_NAME} leaves the file where it is.`;
}
