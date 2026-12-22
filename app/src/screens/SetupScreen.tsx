import type { ModelProgress } from "../api/tauri";
import { Button } from "../components/Button";
import { StatusTop } from "../components/StatusTop";
import type { ModelDownload } from "../hooks/useModels";
import { failureMessage, type JobFailure } from "../job/failures";
import { APP_NAME, phrase } from "../job/messages";
import { formatBytes, progressDetail, timeLeft } from "../job/units";

/** The title while the model downloads or waits to go on. */
const TITLE = `Getting ${APP_NAME} ready`;

/** The words for a missing model, as a job that finds none says them. */
const MISSING = failureMessage({ kind: "modelMissing" });

/** Props of {@link SetupScreen}. */
interface Props {
  /** The download's state. */
  setup: ModelDownload;
  /** Called when the user starts, resumes or retries the download. */
  onDownload: () => void;
  /** Called when the user pauses the download. */
  onPause: () => void;
}

/** The speech model's download: running, paused, failed, refused on this computer, or not begun
 *  because the model went missing. */
export function SetupScreen({ setup, onDownload, onPause }: Props) {
  /** The main button, which starts the download or goes on with it. */
  const start = (label: string) => (
    <Button tone="primary" onClick={onDownload}>
      {label}
    </Button>
  );
  if (setup.phase === "missing") {
    return (
      <StatusTop title={MISSING.title} actions={start(`${MISSING.buttons[0].label}, ${formatBytes(setup.bytes)}`)} alert>
        {APP_NAME} needs it to transcribe. It stays on your computer.
      </StatusTop>
    );
  }
  const { progress } = setup;
  if (setup.phase === "failed") {
    const { title, text, retry } = stopped(setup.failure, progress);
    return (
      <StatusTop title={title} actions={retry && start(retry)} alert>
        {text}
      </StatusTop>
    );
  }
  const share = progress.total ? progress.done / progress.total : 0;
  if (setup.phase === "paused") {
    return (
      <StatusTop title={TITLE} share={share} strong={`Paused at ${amount(progress)}`} actions={start("Resume")}>
        {phrase("goesOn")}
      </StatusTop>
    );
  }
  const left = progress.minutesLeft ? `, ${timeLeft(progress.minutesLeft).toLowerCase()}` : "";
  return (
    <StatusTop title={TITLE} share={share} strong={amount(progress) + left} actions={<Button onClick={onPause}>Pause</Button>}>
      This is the speech model. It downloads once and stays on your computer, which stays awake until it is done.
    </StatusTop>
  );
}

/** How far the download is: "640 MB of 1.6 GB". */
function amount({ done, total }: ModelProgress): string | undefined {
  return progressDetail("bytes", done, total);
}

/** The title and the explanation for a download that stopped by itself, and the button that
 *  tries again, if that can help. That it goes on where it stopped is said only when it can and
 *  something was kept. */
function stopped(failure: JobFailure, progress: ModelProgress): { title: string; text: string; retry?: string } {
  // `other` speaks of a transcription, which this is not.
  const known: JobFailure = failure.kind === "other" ? { kind: "modelDownloadFailed", detail: failure.detail } : failure;
  const { title, body, buttons } = failureMessage(known);
  const retry = buttons.find(({ action }) => action === "tryAgain")?.label;
  if (known.kind === "notEnoughSpace") {
    const [needed, free] = [known.neededBytes, known.freeBytes].map(formatBytes);
    const text = `The speech model needs ${needed} free, and ${APP_NAME} found ${free}. Free some space, then try again.`;
    return { title, text, retry };
  }
  const goesOn = retry && progress.done > 0;
  return { title, text: goesOn ? `Stopped at ${amount(progress)}. ${body} ${phrase("goesOn")}` : body, retry };
}
