import type { ReactNode } from "react";

import type { LicenceView } from "../api/tauri";
import { needsPlanWords } from "../job/licence";
import { Button } from "./Button";
import { Notice } from "./Notice";
import { StatusTop } from "./StatusTop";
import { TryAgain } from "./TryAgain";

/** Props of {@link NeedsPlan}. */
interface Props {
  /** The licence as Rust has it. */
  licence: LicenceView;
  /** The lecture's link, as `shownLink` gives it, where this is the top of the home page. */
  link?: string;
  /** Shows the Plans screen. */
  onSeePlans?: () => void;
  /** Goes to Settings' Licence tab, to enter a key. */
  onEnterKey?: () => void;
  /** Has Rust read the licence again, which asks for the Keychain again. */
  onTryAgain?: () => void;
  /** Another button, after these. */
  other?: ReactNode;
}

/** In place of the link form, or of a job Rust refused, when no plan covers the lecture: the
 *  free lectures are used, the plan ended, or, for a job, the Keychain that counts them could
 *  not be read, with Try again. */
export function NeedsPlan({ licence, link, onSeePlans, onEnterKey, onTryAgain, other }: Props) {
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
  if (link !== undefined) {
    return (
      <StatusTop link={link} title={words.title} actions={actions}>
        {words.body}
      </StatusTop>
    );
  }
  return (
    <Notice title={words.title} actions={actions} alert>
      {words.body}
    </Notice>
  );
}
