import { stopWords } from "../job/queue";
import { Dialog } from "./Dialog";

/** Props of {@link StopDialog}. */
interface Props {
  /** How many lectures are not done, the running one included. */
  lectures: number;
  /** Stops the running lecture; the rest go on. */
  onStopOne: () => void;
  /** Stops the whole list. */
  onStopAll: () => void;
  /** Closes the question and keeps working. */
  onKeep: () => void;
}

/** Asks before stopping, which discards what is made of the running lecture: that one alone, or
 *  all of them once more wait. */
export function StopDialog({ lectures, onStopOne, onStopAll, onKeep }: Props) {
  const keep = { label: "Keep going", onClick: onKeep };
  const stop =
    lectures === 1
      ? [{ label: "Stop and discard", tone: "danger", onClick: onStopOne } as const]
      : [
          { label: lectures === 2 ? "Stop both" : `Stop all ${lectures}`, onClick: onStopAll },
          { label: "Stop this one", tone: "danger", onClick: onStopOne } as const,
        ];
  return (
    <Dialog title="Stop this transcription?" actions={[keep, ...stop]} onClose={onKeep}>
      {stopWords(lectures)}
    </Dialog>
  );
}
