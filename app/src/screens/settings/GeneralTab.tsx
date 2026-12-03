import type { GeneralSettings } from "../../api/tauri";
import { FolderField } from "../../components/FolderField";
import { LanguagePicker } from "../../components/LanguagePicker";
import { Switch } from "../../components/Switch";
import { DEFAULT_LANGUAGE } from "../../job/languages";
import { APP_NAME } from "../../job/messages";
import type { SettingsProps } from "./props";
import { SavedHere } from "./SavedHere";
import { SignOutCard } from "./SignOutCard";
import { SpeechModelCard } from "./SpeechModelCard";
import { UpdatesCard } from "./UpdatesCard";

/** The default language, where transcripts go and what is kept after a job; beside them,
 *  updates, the speech model and signing out of the logins made inside the app. */
export function GeneralTab(props: SettingsProps) {
  const { general } = props;
  return (
    <div className="settings-general">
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
      </div>
      <div className="settings-side settings-cards">
        <UpdatesCard updates={props.updates} />
        <SpeechModelCard bytes={props.modelBytes} />
        <SignOutCard />
        <SavedHere />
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
