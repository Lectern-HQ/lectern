import type { ReactNode } from "react";

import type { LicenceView } from "../api/tauri";
import { needsPlanWords } from "../job/licence";
import { Button } from "./Button";
import { StatusTop } from "./StatusTop";
import { TryAgain } from "./TryAgain";

/** Props of {@link NeedsPlan}. */
interface Props {
  /** The licence as Rust has it. */
  licence: LicenceView;
  /** The lecture's link, as `shownLink` gives it. */
  link: string;
  /** Shows the Plans screen. */
  onSeePlans?: () => void;
  /** Shows the Plans screen at its key field. */
  onEnterKey?: () => void;
  /** Has Rust read the licence again, which asks for the Keychain again. */
  onTryAgain?: () => void;
  /** Another button, after these. */
  other?: ReactNode;
  /** Whether it is under a list of lectures. */
  under?: boolean;
}

/** In place of the link form, or for a lecture Rust refused, when no plan covers it: the
 *  free lectures are used, the plan ended, or, for a refused one, the Keychain that counts them could
 *  not be read, with Try again. */
export function NeedsPlan({ licence, link, onSeePlans, onEnterKey, onTryAgain, other, under }: Props) {
  const words = needsPlanWords(licence);
  const actions = (
    <>
      {licence.keychainUnreadable ? (
        <TryAgain onClick={onTryAgain} primary />
      ) : (
        <Button tone="primary" onClick={onSeePlans}>
          See plans
        </Button>
      )}
      <Button onClick={onEnterKey}>I have a key</Button>
      {other}
    </>
  );
  return (
    <StatusTop link={link} title={words.title} actions={actions} under={under}>
      {words.body}
    </StatusTop>
  );
}
