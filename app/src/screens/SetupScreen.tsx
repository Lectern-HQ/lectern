import { AwakeNote } from "../components/AwakeNote";
import { FailureBanner } from "../components/FailureBanner";
import { DownloadProgress } from "../components/DownloadProgress";
import { StepCount } from "../components/StepCount";
import { formatBytes } from "../job/units";
import { LANGUAGES } from "../job/languages";
import type { ModelSetup } from "../hooks/useModels";
import { APP_NAME } from "../job/messages";

/** The download's state, while the models are missing. */
type Setup = Extract<ModelSetup, { phase: "needed" | "downloading" }>;

/** Props of {@link SetupScreen}. */
interface Props {
  /** The download's state, while the models are missing. */
  setup: Setup;
  /** Whether this screen ends the first run, so it shows "Step 4 of 4". */
  firstRun?: boolean;
  /** Called when the user starts, resumes or retries the download. */
  onDownload: () => void;
  /** Called when the user pauses the download. */
  onPause: () => void;
}

/** The speech model's size, the free space, and its download. The last first-run step. */
export function SetupScreen({ setup, firstRun = false, onDownload, onPause }: Props) {
  return (
    <main className="page setup">
      <div className="col setup-col">
        {firstRun && <StepCount step="model" />}
        <header>
          <h1 className="t-title page-title">Download the speech model</h1>
          <p className="t-small text2 setup-sub">
            {APP_NAME} transcribes on your computer with a speech model. It is downloaded once, and your lectures never
            leave your computer.
          </p>
        </header>
        {setup.failure && <FailureBanner failure={setup.failure} />}
        <ModelCard setup={setup} />
        <SetupFoot setup={setup} onDownload={onDownload} onPause={onPause} />
      </div>
    </main>
  );
}

/** The ruled section with the model, its download bar, and the sizes. */
function ModelCard({ setup }: { setup: Setup }) {
  const { status, progress } = setup;
  const languages = LANGUAGES.filter((l) => l.code !== "auto").map((l) => l.label);
  return (
    <section className="card setup-card" aria-label="Speech model">
      <div>
        <div className="strong">Speech model</div>
        <div className="t-cap">{languages.join(", ")}</div>
      </div>
      {progress && <DownloadProgress progress={progress} label="Speech model" />}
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
          <dd className="strong">This Mac only</dd>
        </div>
      </dl>
    </section>
  );
}

/** The note on the left and the download's button on the right. */
function SetupFoot({ setup, onDownload, onPause }: Omit<Props, "firstRun">) {
  const { progress, failure } = setup;
  const downloading = setup.phase === "downloading";
  return (
    <footer className="foot">
      <div className="t-small text2">
        {downloading ? (
          <AwakeNote activity="downloads" />
        ) : (
          progress && !failure && <div>Paused. {APP_NAME} continues where it stopped.</div>
        )}
      </div>
      {downloading ? (
        <button className="btn" type="button" onClick={onPause}>
          Pause
        </button>
      ) : (
        <button className="btn btn-primary foot-next-sm" type="button" onClick={onDownload}>
          {failure ? "Retry" : progress ? "Resume download" : "Download"}
        </button>
      )}
    </footer>
  );
}
