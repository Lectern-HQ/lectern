import { FolderField } from "../../components/FolderField";
import { LanguagePicker } from "../../components/LanguagePicker";
import { SettingGroup, SettingRow } from "../../components/SettingRow";
import { Switch } from "../../components/Switch";
import type { General } from "../../hooks/useGeneralSettings";
import { DEFAULT_LANGUAGE } from "../../job/languages";

/** The name of the setting for the language spoken in lectures. */
const LANGUAGE = "Spoken language";

/** The name of the setting that keeps the recording. */
const KEEP_MEDIA = "Keep the recording";

/** The language lectures start with, where transcripts go and whether recordings are kept. The
 *  last two have no line when Rust could not read the settings. */
export function LecturesGroup({ settings }: { settings: General }) {
  const { general } = settings;
  return (
    <SettingGroup title="Lectures">
      <SettingRow label={LANGUAGE} note="Used unless you change it for a lecture">
        <LanguagePicker
          label={LANGUAGE}
          value={general?.language ?? DEFAULT_LANGUAGE}
          onChange={(code) => void settings.chooseLanguage(code)}
        />
      </SettingRow>
      {general && <FolderField folder={general.outputFolder} onChange={settings.chooseOutputFolder} />}
      {general && (
        <SettingRow
          label={KEEP_MEDIA}
          note={general.keepMedia ? "Saved next to the transcript" : "Deleted once the transcript is saved"}
        >
          <Switch on={general.keepMedia} onChange={(keep) => void settings.chooseKeepMedia(keep)} label={KEEP_MEDIA} />
        </SettingRow>
      )}
    </SettingGroup>
  );
}
