import { phrase } from "../job/messages";
import { quitWords } from "../job/queue";
import { Dialog } from "./Dialog";

/** Props of {@link QuitDialog}. */
interface Props {
  /** What runs: the list of lectures, or the speech model download. */
  work: "transcription" | "download";
  /** How many lectures are not done, the running one included. */
  lectures: number;
  /** Called when the user quits anyway. */
  onQuit: () => void;
  /** Called when the user keeps working. */
  onKeep: () => void;
}

/** Asks before quitting while work runs, and says what is lost. Keeping on has the focus. */
export function QuitDialog({ work, lectures, onQuit, onKeep }: Props) {
  return (
    <Dialog
      title={work === "download" ? "Stop the download and quit?" : "Stop the transcription and quit?"}
      actions={[
        { label: "Keep going", onClick: onKeep },
        { label: "Quit", tone: "danger", onClick: onQuit },
      ]}
      onClose={onKeep}
    >
      {work === "download" ? phrase("keepsDownload") : quitWords(lectures)}
    </Dialog>
  );
}
