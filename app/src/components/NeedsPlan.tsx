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
}

/** In place of Transcribe when no plan covers the lecture: the free lectures are used or the
 *  plan ended. The link stays in its field and the transcripts stay listed. */
export function NeedsPlan({ licence, onSeePlans, onEnterKey }: Props) {
  const words = needsPlanWords(licence);
  return (
    <Banner tone="warn" icon="lock" title={words.title}>
      {words.body}
      <div className="banner-actions">
        <button className="btn btn-primary btn-sm" type="button" onClick={onSeePlans}>
          See plans
        </button>
        <button className="btn btn-sm" type="button" onClick={onEnterKey}>
          I have a key
        </button>
      </div>
    </Banner>
  );
}
