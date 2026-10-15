import { FailureBanner } from "../components/FailureBanner";
import { Icon } from "../components/Icons";
import { ProgressBar } from "../components/ProgressBar";
import { formatBytes } from "../job/events";
import type { ModelSetup } from "../hooks/useModels";

/** Props of {@link SetupScreen}. */
interface Props {
  /** The download's state, while the models are missing. */
  setup: Extract<ModelSetup, { phase: "needed" | "downloading" }>;
  /** Called when the user starts, resumes or retries the download. */
  onDownload: () => void;
  /** Called when the user pauses the download. */
  onPause: () => void;
}

/** The first run: the speech model's size, the free space, and its download. */
export function SetupScreen({ setup, onDownload, onPause }: Props) {
  const { status, progress, failure } = setup;
  const downloading = setup.phase === "downloading";

  return (
    <>
      <header>
        <h1 className="t-title">Download the speech model</h1>
        <p className="t-small text2 screen-sub">
          Lectern transcribes on your computer with a speech model. It is downloaded once, and your
          lectures never leave your computer.
        </p>
      </header>

      <div className="setup-sizes t-small">
        <span>To download: {formatBytes(status.downloadBytes)}</span>
        {status.freeBytes !== null && <span>Free on your disk: {formatBytes(status.freeBytes)}</span>}
      </div>

      {progress && (
        <div className="setup-progress">
          <ProgressBar share={progress.total ? progress.done / progress.total : 0} label="Speech model" />
          <div className="t-small text2">
            {formatBytes(progress.done)} of {formatBytes(progress.total)}
          </div>
        </div>
      )}

      {failure && <FailureBanner failure={failure} />}

      <footer className="between screen-foot">
        <div className="t-small text2 foot-notes">
          {downloading ? (
            <div className="foot-line">
              <Icon name="clock" small />
              Your computer stays awake while Lectern downloads.
            </div>
          ) : (
            progress && !failure && <div>Paused. Lectern continues where it stopped.</div>
          )}
        </div>
        {downloading ? (
          <button className="btn" type="button" onClick={onPause}>
            Pause
          </button>
        ) : (
          <button className="btn btn-primary" type="button" onClick={onDownload}>
            {failure ? "Retry" : progress ? "Resume download" : "Download"}
          </button>
        )}
      </footer>
    </>
  );
}
