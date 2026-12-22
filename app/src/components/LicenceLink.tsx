import type { LicenceLink } from "../hooks/useLicenceLink";
import { linkActivatedWords, linkQuestion, linkRefusedWords } from "../job/licence";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Notice } from "./Notice";

/** Asks before activating a key a `lectern://` link opened, with its plan and email, so a web
 *  page cannot change the key without the user's word. Activate has the focus. */
export function LinkQuestion({ link }: { link: LicenceLink }) {
  if (!link.asking) return null;
  return (
    <Dialog
      title="Activate this licence?"
      actions={[
        { label: "Cancel", onClick: link.cancel },
        { label: "Activate", tone: "primary", onClick: link.activate },
      ]}
      onClose={link.cancel}
    >
      {linkQuestion(link.asking)}
    </Dialog>
  );
}

/** On the home page after Activate: "Licence activated", or why Rust did not activate the key,
 *  in the words a pasted key gets. It can be dismissed. */
export function LinkOutcomeNotice({ link }: { link: LicenceLink }) {
  const { outcome } = link;
  if (!outcome) return null;
  const activated = outcome.kind === "activated";
  const words = activated ? linkActivatedWords(outcome.key) : linkRefusedWords(outcome.words);
  return (
    <Notice title={words.title} actions={<Button onClick={link.dismiss}>Dismiss</Button>} alert={!activated}>
      {words.body}
    </Notice>
  );
}
