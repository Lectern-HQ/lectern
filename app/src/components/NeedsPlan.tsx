import type { LicenceView } from "../api/tauri";
import { needsPlanWords } from "../job/licence";
import { Button } from "./Button";
import { TryAgain } from "./TryAgain";
import { Notice } from "./Notice";

/** Props of {@link NeedsPlan}. */
interface Props {
  /** The licence as Rust has it. */
  licence: LicenceView;
  /** Shows the Plans screen. */
  onSeePlans?: () => void;
  /** Goes to Settings' Licence tab, to enter a key. */
  onEnterKey?: () => void;
  /** Has Rust read the licence again, which asks for the Keychain again. */
  onTryAgain?: () => void;
  /** Whether that is under way. */
  busy?: boolean;
}

/** In place of Transcribe, or of a job Rust refused, when no plan covers the lecture: the
 *  free lectures are used, the plan ended, or the Keychain that counts them could not be
 *  read, with Try again. The link stays in its field and the transcripts stay listed. */
export function NeedsPlan({ licence, onSeePlans, onEnterKey, onTryAgain, busy }: Props) {
  const words = needsPlanWords(licence);
  const actions = (
    <>
      {licence.keychainUnreadable ? (
        <TryAgain onClick={onTryAgain} busy={busy} primary />
      ) : (
        <Button tone="primary" onClick={onSeePlans}>
          See plans
        </Button>
      )}
      <Button onClick={onEnterKey}>I have a key</Button>
    </>
  );
  return (
    <Notice title={words.title} actions={actions} alert>
      {words.body}
    </Notice>
  );
}
