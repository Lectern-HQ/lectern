import type { LicenceLink } from "../hooks/useLicenceLink";
import { linkActivatedWords, linkQuestion, linkRefusedWords } from "../job/licence";
import { Banner } from "./Banner";
import { ConfirmDialog } from "./ConfirmDialog";

/** Asks before activating a key a `lectern://` link opened, with its plan and email, so a web
 *  page cannot change the key without the user's word. Activate has the focus. */
export function LinkQuestion({ link }: { link: LicenceLink }) {
  if (!link.asking) return null;
  return (
    <ConfirmDialog
      title="Activate this licence?"
      body={linkQuestion(link.asking)}
      confirmLabel="Activate"
      confirmTone="primary"
      keepLabel="Cancel"
      onConfirm={link.activate}
      onKeep={link.cancel}
    />
  );
}

/** On the main screen after Activate: "Licence activated", or why Rust did not activate the key,
 *  in the words a pasted key gets. It can be dismissed. */
export function LinkOutcomeBanner({ link }: { link: LicenceLink }) {
  const { outcome } = link;
  if (!outcome) return null;
  const activated = outcome.kind === "activated";
  const words = activated ? linkActivatedWords(outcome.key) : linkRefusedWords(outcome.words);
  return (
    <Banner tone={activated ? "info" : "warn"} icon={activated ? "check" : "warning"} title={words.title}>
      {words.body}
      <div className="banner-actions">
        <button className="btn btn-sm btn-quiet" type="button" onClick={link.dismiss}>
          Dismiss
        </button>
      </div>
    </Banner>
  );
}
