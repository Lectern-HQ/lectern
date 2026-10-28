import type { LicenceView } from "../api/tauri";
import { needsPlanWords } from "../job/licence";
import { Banner } from "./Banner";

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
}

/** In place of Transcribe, or of a job Rust refused, when no plan covers the lecture: the
 *  free lectures are used, the plan ended, or the Keychain that counts them could not be
 *  read, with Try again. The link stays in its field and the transcripts stay listed. */
export function NeedsPlan({ licence, onSeePlans, onEnterKey, onTryAgain }: Props) {
  const words = needsPlanWords(licence);
  return (
    <Banner tone="warn" icon="lock" title={words.title}>
      {words.body}
      <div className="banner-actions">
        {licence.keychainUnreadable ? (
          <button className="btn btn-primary btn-sm" type="button" onClick={onTryAgain}>
            Try again
          </button>
        ) : (
          <button className="btn btn-primary btn-sm" type="button" onClick={onSeePlans}>
            See plans
          </button>
        )}
        <button className="btn btn-sm" type="button" onClick={onEnterKey}>
          I have a key
        </button>
      </div>
    </Banner>
  );
}
