import { useState } from "react";

import type { LicenceView, PlanView } from "../../api/tauri";
import { Button } from "../../components/Button";
import { KeyEntry } from "../../components/KeyEntry";
import { PlanSummary } from "../../components/PlanSummary";
import type { Licence } from "../../hooks/useLicence";
import { APP_NAME } from "../../job/messages";
import { TryAgain } from "../../components/TryAgain";
import { useFocusOnAccess } from "../../hooks/useFocusOnAccess";
import { freeCount, freeNote, planLine } from "../../job/licence";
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
          <div className="actions">
            <TryAgain onClick={licence.refresh} busy={licence.refreshing} />
          </div>
        )}
      </section>
      <KeyEntry label="Licence key" onActivate={licence.activate} onSeePlans={onSeePlans} />
    </div>
  );
}

/** With a key: its plan and the computers it is active on; after it ended, See plans and a field
 *  for a new key. */
function WithKey({ view, plan, licence, onSeePlans }: Props & { view: LicenceView; plan: PlanView }) {
  const [entering, setEntering] = useState(false);
  return (
    <div className="settings-licence">
      <PlanSummary
        plan={plan}
        line={planLine(view, plan, licence.renewing)}
        onManage={plan.ended ? undefined : () => licence.open("manage")}
        onRemove={() => void licence.remove()}
      >
        {!plan.ended && (
          <button className="lnk plan-manage" type="button" onClick={onSeePlans}>
            See your plan
          </button>
        )}
        {plan.ended && (
          <div className="actions">
            <Button tone="primary" onClick={onSeePlans}>
              See plans
            </Button>
            <Button onClick={() => setEntering(true)}>
              Enter a new key
            </Button>
          </div>
        )}
      </PlanSummary>
      <YourMacs key={`${plan.email} ${plan.expires}`} />
      {plan.ended && entering && <KeyEntry label="New licence key" onActivate={licence.activate} />}
    </div>
  );
}
