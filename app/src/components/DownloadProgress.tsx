import { ProgressBar } from "./ProgressBar";

/** Props of {@link DownloadProgress}. */
interface Props {
  /** How much is done, from 0 to 1. */
  share: number;
  /** The bar's name for screen readers. */
  label: string;
  /** Where the download is, under the bar on the left: "630 MB of 1.6 GB". */
  status: string;
  /** The time left or the percentage, on the right, if there is one. */
  aside?: string;
}

/** A download's bar with where it is under it, and the time left or the percentage. */
export function DownloadProgress({ share, label, status, aside }: Props) {
  return (
    <div className="setup-progress">
      <ProgressBar share={share} label={label} />
      <div className="between">
        <span className="t-small strong">{status}</span>
        {aside && <span className="t-small text2">{aside}</span>}
      </div>
    </div>
  );
}
