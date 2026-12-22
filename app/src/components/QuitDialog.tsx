import { phrase } from "../job/messages";
import { Dialog } from "./Dialog";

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
    <Dialog
      title={TEXT[work].title}
      actions={[
        { label: "Keep going", onClick: onKeep },
        { label: "Quit", tone: "danger", onClick: onQuit },
      ]}
      onClose={onKeep}
    >
      {TEXT[work].body}
    </Dialog>
  );
}
