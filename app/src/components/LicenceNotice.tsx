import type { Licence } from "../hooks/useLicence";
import { keychainWords, noticeWords } from "../job/licence";
import { Button } from "./Button";
import { Notice } from "./Notice";
import { TryAgain } from "./TryAgain";

/** Props of {@link LicenceNotice}. */
interface Props {
  /** The licence and its actions. */
  licence: Licence;
  /** Goes to the licence in Settings. */
  onOpenSettings: () => void;
}

/** On the home page when Rust sends a notice: near the end of a plan, the
 *  plan was not renewed, it needs support to renew, or the app needs to go online once; at
 *  start, this computer could not be activated because the key is on all its computers or was revoked.
 *  It blocks nothing, and OK closes it. */
export function LicenceNotice({ licence, onOpenSettings }: Props) {
  const words = licence.licence && noticeWords(licence.licence);
  if (!words || licence.dismissed) return null;
  const notice = licence.licence?.notice;
  const other =
    notice === "notRenewed" ? (
      <Button onClick={() => licence.open("manage")}>Manage your plan</Button>
    ) : (
      notice === "tooManyMacs" && <Button onClick={onOpenSettings}>Open Settings</Button>
    );
  const actions = (
    <>
      {other}
      <Button tone={other ? "quiet" : "outline"} onClick={licence.dismiss}>
        OK
      </Button>
    </>
  );
  return (
    <Notice title={words.title} actions={actions}>
      {words.body}
    </Notice>
  );
}

/** On the home page while the licence's record cannot be read: no lecture can be transcribed
 *  until it can, or a key is entered. */
export function KeychainNotice({ licence, onEnterKey }: { licence: Licence; onEnterKey: () => void }) {
  const { title, body } = keychainWords();
  const actions = (
    <>
      <TryAgain onClick={licence.refresh} busy={licence.refreshing} />
      <Button tone="quiet" onClick={onEnterKey}>
        I have a key
      </Button>
    </>
  );
  return (
    <Notice title={title} actions={actions} alert>
      {body}
    </Notice>
  );
}
