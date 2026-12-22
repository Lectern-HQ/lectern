import { AwakeNote } from "../components/AwakeNote";
import { Banner } from "../components/Banner";
import { DownloadProgress } from "../components/DownloadProgress";
import { FailureBanner } from "../components/FailureBanner";
import { Icon } from "../components/Icons";
import { StepCount } from "../components/StepCount";
import { formatBytes, timeLeft } from "../job/units";
import { modelLanguages } from "../job/languages";
import type { ModelSetup } from "../hooks/useModels";
import { failureMessage } from "../job/failures";
import { APP_NAME } from "../job/messages";
import { computerName } from "../job/platform";

/** The download's state, while the models are missing or just installed. */
type Setup = Extract<ModelSetup, { phase: "needed" | "downloading" | "done" }>;

/** The title for a missing model, as the failure banner says it, from the shared list. */
const MISSING_TITLE = failureMessage({ kind: "modelMissing" }).title;

/** Props of {@link SetupScreen}. */
interface Props {
  /** The download's state, while the models are missing or just installed. */
  setup: Setup;
  /** Whether this screen ends the first run: "Step 4 of 4" and Back; else the model went missing. */
  firstRun?: boolean;
  /** Called when the user starts, resumes or retries the download. */
  onDownload: () => void;
  /** Called when the user pauses the download. */
  onPause: () => void;
  /** Goes back to the first run's browser step. */
  onBack?: () => void;
  /** Leaves the finished download for the main screen. */
  onContinue: () => void;
}

/** The speech model's size, the free space, and its download: the last first-run step, or
 *  the screen shown when the model went missing later. */
export function SetupScreen(props: Props) {
  const { setup, firstRun = false } = props;
  return (
    <main className="page setup">
      <div className="col">
        {firstRun && <StepCount step="model" />}
        <header>
          <h1 className="t-title page-title">{firstRun ? "Download the speech model" : MISSING_TITLE}</h1>
          <p className="t-small text2 setup-sub">
            {APP_NAME} transcribes on your computer with a speech model. It is downloaded once, and your lectures never
            leave your computer.
          </p>
        </header>
        <SetupBanner setup={setup} firstRun={firstRun} />
        <ModelCard setup={setup} />
        {setup.phase === "downloading" && (
          <div className="t-small text2">
            <AwakeNote activity="downloads" />
          </div>
        )}
        <SetupFoot {...props} />
      </div>
    </main>
  );
}

/** Why the last download stopped, or, outside the first run, that the model is missing. */
function SetupBanner({ setup, firstRun }: { setup: Setup; firstRun: boolean }) {
  if (setup.failure) return <FailureBanner failure={setup.failure} />;
  if (firstRun || setup.progress) return null;
  return (
    <Banner tone="warn" icon="warning" title={MISSING_TITLE}>
      The speech model is not installed yet. Download it to keep transcribing.
    </Banner>
  );
}

/** The ruled section with the model, its download bar, and the sizes. */
function ModelCard({ setup }: { setup: Setup }) {
  const { status } = setup;
  const line = progressLine(setup);
  return (
    <section className="card setup-card" aria-label="Speech model">
      <div className="between">
        <div>
          <div className="strong">Speech model</div>
          <div className="t-cap">{modelLanguages().join(", ")}</div>
        </div>
        {setup.phase === "done" && (
          <span className="chip chip-accent">
            <Icon name="check" small />
            Installed
          </span>
        )}
      </div>
      <DownloadProgress share={line.share} label="Speech model" status={line.status} aside={line.aside} />
      <dl className="setup-sizes">
        <div>
          <dt className="t-cap">Download size</dt>
          <dd className="strong">{formatBytes(status.downloadBytes)}</dd>
        </div>
        {status.freeBytes !== null && (
          <div>
            <dt className="t-cap">Free disk space</dt>
            <dd className="strong">{formatBytes(status.freeBytes)}</dd>
          </div>
        )}
        <div>
          <dt className="t-cap">Saved on</dt>
          <dd className="strong">This {computerName()} only</dd>
        </div>
      </dl>
    </section>
  );
}

/** What the bar and the line under it say. */
interface ProgressLine {
  /** How much is done, from 0 to 1. */
  share: number;
  /** Where the download is. */
  status: string;
  /** The time left or the percentage, if any. */
  aside?: string;
}

/** The bar and its line in the design's words for each state of the download. */
function progressLine(setup: Setup): ProgressLine {
  const { progress, failure } = setup;
  if (!progress) return { share: 0, status: "Not downloaded" };
  const total = formatBytes(progress.total);
  if (setup.phase === "done") return { share: 1, status: `${total} of ${total}` };
  const of = `${formatBytes(progress.done)} of ${total}`;
  const share = progress.total ? progress.done / progress.total : 0;
  if (setup.phase === "downloading") {
    return { share, status: of, aside: progress.minutesLeft ? timeLeft(progress.minutesLeft) : undefined };
  }
  const percent = `${Math.round(share * 100)}%`;
  if (failure) return { share, status: `Stopped at ${of}`, aside: percent };
  return { share, status: `Paused. ${APP_NAME} continues where it stopped.`, aside: percent };
}

/** Back (first run only) or Pause on the left, the download's next step on the right. */
function SetupFoot({ setup, firstRun, onDownload, onPause, onBack, onContinue }: Props) {
  if (setup.phase === "downloading") {
    return (
      <footer className="foot">
        <button className="btn" type="button" onClick={onPause}>
          <Icon name="pause" small />
          Pause
        </button>
        <button className="btn btn-primary foot-next-sm" type="button" disabled>
          Continue
        </button>
      </footer>
    );
  }
  const back = firstRun && onBack && setup.phase !== "done";
  return (
    <footer className="foot">
      {back ? (
        <button className="btn btn-quiet" type="button" onClick={onBack}>
          Back
        </button>
      ) : (
        <span />
      )}
      <NextButton setup={setup} onDownload={onDownload} onContinue={onContinue} />
    </footer>
  );
}

/** Continue once installed, Retry after a failure, else Download or Resume download. */
function NextButton({ setup, onDownload, onContinue }: Pick<Props, "setup" | "onDownload" | "onContinue">) {
  if (setup.phase === "done") {
    return (
      <button className="btn btn-primary foot-next-sm" type="button" onClick={onContinue}>
        Continue
      </button>
    );
  }
  if (setup.failure) {
    return (
      <button className="btn btn-primary" type="button" onClick={onDownload}>
        Retry
      </button>
    );
  }
  return (
    <button className="btn btn-primary" type="button" onClick={onDownload}>
      <Icon name="download" small />
      {setup.progress ? "Resume download" : "Download"}
    </button>
  );
}
