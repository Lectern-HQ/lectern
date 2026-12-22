import type { UpdateView } from "../job/updateView";
import { Button } from "./Button";
import { DownloadLatest } from "./DownloadLatest";
import { HighlightTitle } from "./HighlightTitle";

/** An update's title, filling with yellow while it downloads. */
export function UpdateTitle({ view }: { view: UpdateView }) {
  return view.share === undefined ? view.title : <HighlightTitle title={view.title} share={view.share} small />;
}

/** Props of {@link UpdateActions}. */
interface Props {
  /** The update as the notice words it. */
  view: UpdateView;
  /** Starts the install. */
  onInstall: () => void;
  /** Stops the download. */
  onCancel: () => void;
}

/** An update's buttons: Cancel while it downloads, else its install or Retry, and the website's
 *  download when the view offers them. */
export function UpdateActions({ view, onInstall, onCancel }: Props) {
  if (view.share !== undefined) return <Button onClick={onCancel}>Cancel</Button>;
  return (
    <>
      {view.action && (
        <Button tone="primary" onClick={onInstall}>
          {view.action}
        </Button>
      )}
      {view.download && <DownloadLatest />}
    </>
  );
}
