import { useState } from "react";

import type { LicenceView, PlanView } from "../../api/tauri";
import { KeyEntry } from "../../components/KeyEntry";
import { PlanSummary } from "../../components/PlanSummary";
import type { Licence } from "../../hooks/useLicence";
import { APP_NAME } from "../../job/messages";
import { TryAgain } from "../../components/TryAgain";
import { useFocusOnAccess } from "../../hooks/useFocusOnAccess";
import { freeCount, freeNote, planLine, renews } from "../../job/licence";
import { YourMacs } from "./YourMacs";

/** Props of {@link LicenceTab}. */
interface Props {
  /** The licence and its calls. */
  licence: Licence;
  /** Shows the Plans screen. */
  onSeePlans: () => void;
}

/** The free lectures and a key field without a key; with one, its plan, and after a plan
 *  ended, the way to a new one. */
export function LicenceTab({ licence, onSeePlans }: Props) {
  const view = licence.licence;
  if (!view) return <p className="t-small text2">{APP_NAME} could not read its licence.</p>;
  if (!view.plan) return <NoKey view={view} licence={licence} onSeePlans={onSeePlans} />;
  return <WithKey view={view} plan={view.plan} licence={licence} onSeePlans={onSeePlans} />;
}

/** Before a key: how many free lectures are left, and the key field. */
function NoKey({ view, licence, onSeePlans }: Props & { view: LicenceView }) {
  const heading = useFocusOnAccess<HTMLHeadingElement>(view.keychainUnreadable);
  return (
    <div className="settings-licence">
      <section className="card">
        <div className="between">
          <h2 className="settings-h" ref={heading} tabIndex={-1}>
            Free lectures
          </h2>
          <span className="t-small strong">{freeCount(view)}</span>
        </div>
        <p className="t-cap">{freeNote(view)}</p>
        {view.keychainUnreadable && (
          <div className="banner-actions">
            <TryAgain onClick={licence.refresh} busy={licence.refreshing} />
          </div>
        )}
      </section>
      <KeyEntry label="Licence key" onActivate={licence.activate} onSeePlans={onSeePlans} />
    </div>
  );
}

/** With a key: its plan and the Macs it is active on; after it ended, See plans and a field
 *  for a new key. */
function WithKey({ view, plan, licence, onSeePlans }: Props & { view: LicenceView; plan: PlanView }) {
  const [entering, setEntering] = useState(false);
  return (
    <div className="settings-licence">
      <PlanSummary
        plan={plan}
        line={planLine(view, plan, licence.renewing && renews(plan))}
        onManage={renews(plan) && !plan.ended ? () => licence.open("manage") : undefined}
        onRemove={() => void licence.remove()}
      >
        {plan.ended && (
          <div className="banner-actions">
            <button className="btn btn-primary btn-sm" type="button" onClick={onSeePlans}>
              See plans
            </button>
            <button className="btn btn-sm" type="button" onClick={() => setEntering(true)}>
              Enter a new key
            </button>
          </div>
        )}
      </PlanSummary>
      <YourMacs key={`${plan.email} ${plan.expires ?? ""}`} />
      {plan.ended && entering && <KeyEntry label="New licence key" onActivate={licence.activate} />}
    </div>
  );
}
