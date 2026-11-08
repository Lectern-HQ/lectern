import type { Licence } from "../hooks/useLicence";
import { noticeWords } from "../job/licence";
import { Banner } from "./Banner";

/** On the main screen when Rust sends a notice: near the end of a Monthly or Yearly plan, the
 *  plan was not renewed, it needs support to renew, or the app needs to go online once; at
 *  start, this Mac could not be activated because the key is on all its Macs or was revoked.
 *  It blocks nothing and can be dismissed. */
export function LicenceNotice({ licence }: { licence: Licence }) {
  const words = licence.licence && noticeWords(licence.licence);
  if (!words || licence.dismissed) return null;
  const notRenewed = licence.licence?.notice === "notRenewed";
  const warning = notRenewed || licence.licence?.notice !== "connectToRenew";
  return (
    <Banner tone={warning ? "warn" : "info"} icon={warning ? "warning" : "info"} title={words.title}>
      {words.body}
      <div className="banner-actions">
        {notRenewed && (
          <button className="btn btn-sm" type="button" onClick={() => licence.open("manage")}>
            Manage plan
          </button>
        )}
        <button className="btn btn-sm btn-quiet" type="button" onClick={licence.dismiss}>
          Dismiss
        </button>
      </div>
    </Banner>
  );
}
