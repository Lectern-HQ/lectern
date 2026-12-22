import type { Licence } from "../hooks/useLicence";
import { noticeWords } from "../job/licence";
import { Button } from "./Button";
import { Notice } from "./Notice";

/** On the home page when Rust sends a notice: near the end of a plan, the
 *  plan was not renewed, it needs support to renew, or the app needs to go online once; at
 *  start, this computer could not be activated because the key is on all its computers or was revoked.
 *  It blocks nothing and can be dismissed. */
export function LicenceNotice({ licence }: { licence: Licence }) {
  const words = licence.licence && noticeWords(licence.licence);
  if (!words || licence.dismissed) return null;
  const notice = licence.licence?.notice;
  const actions = (
    <>
      {notice === "notRenewed" && <Button onClick={() => licence.open("manage")}>Manage plan</Button>}
      <Button tone="quiet" onClick={licence.dismiss}>
        Dismiss
      </Button>
    </>
  );
  return (
    <Notice title={words.title} actions={actions} alert={notice !== "connectToRenew"}>
      {words.body}
    </Notice>
  );
}
