import type { LicenceNotice, PlanView } from "../api/tauri";
import { activePlanWords } from "../job/licence";
import { planName, SUPPORT_EMAIL, VAT_NOTE } from "../job/plans";
import { Icon } from "./Icons";

/** Props of {@link YourPlan}. */
interface Props {
  /** The active plan, as Rust has it. */
  plan: PlanView;
  /** The notice Rust sent about the plan, which says whether it renews, or null. */
  notice: LicenceNotice | null;
  /** Has Rust open the page to manage the plan; without it, as for Lifetime, there is no Manage. */
  onManage?: () => void;
  /** Goes to Settings' Licence tab, where the key is kept. */
  onOpenLicence: () => void;
}

/** The Plans screen while a plan is active: that plan, until when it is active and how it
 *  goes on, Manage for a plan that renews, and where to write about a payment. Nothing is
 *  offered to buy. */
export function YourPlan({ plan, notice, onManage, onOpenLicence }: Props) {
  const words = activePlanWords(plan, notice);
  return (
    <section className="plans screen-col your-plan-screen" aria-labelledby="your-plan-title">
      <div>
        <h1 className="t-display plans-title" id="your-plan-title">
          Your plan
        </h1>
        <p className="t-small text2 plans-sub">Your transcripts stay yours, with or without a plan.</p>
      </div>
      <div className="card your-plan">
        <div className="between your-plan-head">
          <h2 className="strong your-plan-name">{planName(plan.plan)}</h2>
          <span className="chip chip-accent">Active</span>
        </div>
        <p className="t-lead">{words.title}</p>
        <p className="t-small text2 your-plan-body">{words.body}</p>
        {onManage && (
          <div className="your-plan-manage">
            <button className="btn btn-primary" type="button" onClick={onManage}>
              Manage your plan
              <Icon name="open" small />
            </button>
            <span className="t-small text2">Opens your billing page on Stripe in your browser.</span>
          </div>
        )}
      </div>
      <p className="quiet-line">
        <Icon name="info" small />
        <span>Anything about a payment? Write to {SUPPORT_EMAIL}.</span>
      </p>
      <div className="between plans-foot">
        <span className="t-small text2 your-plan-key">
          Your key is in{" "}
          <button className="lnk" type="button" onClick={onOpenLicence}>
            Settings, Licence
          </button>
          .
        </span>
        <span className="t-cap">{VAT_NOTE}</span>
      </div>
    </section>
  );
}
