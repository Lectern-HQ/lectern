import type { UpdateView } from "../job/updateView";
import { Button } from "./Button";
import { DownloadLatest } from "./DownloadLatest";
import { ProgressBar } from "./ProgressBar";

/** An update's title, over a bar while it downloads. */
export function UpdateTitle({ view }: { view: UpdateView }) {
  return (
    <>
      {view.title}
      {view.share !== undefined && <ProgressBar share={view.share} label={view.title} />}
    </>
  );
}

/** Props of {@link UpdateActions}. */
interface Props {
  /** The update as the notice words it. */
  view: UpdateView;
  /** Starts the install. */
  onInstall: () => void;
  /** Stops the download. */
  onCancel: () => void;
  /** The install button's look; `primary` in Settings. */
  tone?: "primary" | "outline";
}

/** An update's buttons: Cancel while it downloads, else its install or Try again, and the website's
 *  download when the view offers them. */
export function UpdateActions({ view, onInstall, onCancel, tone = "primary" }: Props) {
  if (view.share !== undefined) return <Button onClick={onCancel}>Cancel</Button>;
  return (
    <>
      {view.action && (
        <Button tone={tone} onClick={onInstall}>
          {view.action}
        </Button>
      )}
      {view.download && <DownloadLatest />}
    </>
  );
}
