import { phrase } from "../job/messages";
import { ConfirmDialog } from "./ConfirmDialog";

/** Props of {@link QuitDialog}. */
interface Props {
  /** What runs: a transcription, or the speech model download. */
  work: "transcription" | "download";
  /** Called when the user quits anyway. */
  onQuit: () => void;
  /** Called when the user keeps working. */
  onKeep: () => void;
}

/** What each kind of work loses on quit, said before quitting. */
const TEXT = {
  transcription: { title: "Stop the transcription and quit?", body: phrase("stopDiscards") },
  download: { title: "Stop the download and quit?", body: phrase("keepsDownload") },
} as const;

/** Asks before quitting while work runs. Keeping on has the focus. */
export function QuitDialog({ work, onQuit, onKeep }: Props) {
  return (
    <ConfirmDialog
      title={TEXT[work].title}
      body={TEXT[work].body}
      confirmLabel="Quit"
      keepLabel="Keep going"
      onConfirm={onQuit}
      onKeep={onKeep}
    />
  );
}
