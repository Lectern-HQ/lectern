import type { GeneralSettings } from "../../api/tauri";
import { Button } from "../../components/Button";
import { FolderField } from "../../components/FolderField";
import { LanguagePicker } from "../../components/LanguagePicker";
import { SettingRow } from "../../components/SettingRow";
import { Switch } from "../../components/Switch";
import { DEFAULT_LANGUAGE } from "../../job/languages";
import { APP_NAME } from "../../job/messages";
import type { SettingsProps } from "./props";
import { SavedHere } from "./SavedHere";
import { SignOutCard } from "./SignOutCard";
import { SpeechModelCard } from "./SpeechModelCard";
import { UpdatesCard } from "./UpdatesCard";

/** The default language, where transcripts go and what is kept after a job; then updates, the
 *  speech model, signing out of the logins made inside the app, and Privacy. */
export function GeneralTab(props: SettingsProps) {
  const { general } = props;
  return (
    <div className="settings-side">
      <div>
        <SettingRow label="Default transcript language">
          <LanguagePicker
            label="Default transcript language"
            value={general?.language ?? DEFAULT_LANGUAGE}
            onChange={props.onChooseLanguage}
          />
        </SettingRow>
        {general && <FolderField folder={general.outputFolder} onChange={props.onChooseFolder} />}
        {general && (
          <SettingRow label={KEEP_MEDIA} note={keepMediaNote(general)}>
            <Switch on={general.keepMedia} onChange={props.onKeepMedia} label={KEEP_MEDIA} />
          </SettingRow>
        )}
        <SettingRow label="Privacy" note={`What ${APP_NAME} reads and what it sends`}>
          <Button onClick={props.onReadPrivacy}>Read</Button>
        </SettingRow>
      </div>
      <UpdatesCard updates={props.updates} />
      <SpeechModelCard bytes={props.modelBytes} />
      <SignOutCard />
      <SavedHere />
    </div>
  );
}

/** The name of the setting that keeps the recording. */
const KEEP_MEDIA = "Keep the downloaded media";

/** What keeping the downloaded media means, as it is set now. */
function keepMediaNote(general: GeneralSettings): string {
  return general.keepMedia
    ? `On. ${APP_NAME} keeps the recording next to the transcript, with the same name.`
    : `Off. ${APP_NAME} deletes the video and audio after it saves the transcript.`;
}
