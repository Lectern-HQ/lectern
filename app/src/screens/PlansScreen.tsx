import type { LicenceView, PlanPage } from "../api/tauri";
import { Icon } from "../components/Icons";
import { TryAgain } from "../components/TryAgain";
import { useFocusOnAccess } from "../hooks/useFocusOnAccess";
import { freeSummary, KEYCHAIN_HINT } from "../job/licence";
import { PLANS, VAT_NOTE, type PlanInfo } from "../job/plans";

/** Props of {@link PlansScreen}. */
interface Props {
  /** The licence as Rust has it, for the free lectures line; null outside the app. */
  licence: LicenceView | null | undefined;
  /** Has Rust open a plan's payment page in the browser. */
  onBuy: (page: PlanPage) => void;
  /** Goes to Settings' Licence tab, to enter a key. */
  onEnterKey: () => void;
  /** Has Rust read the licence again, after the Keychain could not be read. */
  onTryAgain?: () => void;
  /** Whether Rust is reading the licence again. */
  refreshing?: boolean;
}

/** The three plans, each with Buy, which opens the payment page in the browser: payment
 *  never happens in the app. The sidebar leads here, so there is no Back. */
export function PlansScreen({ licence, onBuy, onEnterKey, onTryAgain, refreshing }: Props) {
  const title = useFocusOnAccess<HTMLHeadingElement>(licence?.keychainUnreadable);
  const keychain = licence?.keychainUnreadable;
  return (
    <section className="plans screen-col" aria-labelledby="plans-title">
      <div>
        <h1 className="t-display plans-title" id="plans-title" ref={title} tabIndex={-1}>
          Choose a plan
        </h1>
        <p className="t-small text2 plans-sub">
          {licence ? `${freeSummary(licence)} ` : ""}
          {keychain ? `${KEYCHAIN_HINT} ` : ""}Pick the plan that fits how you study. Your transcripts stay yours.
        </p>
        {keychain && <TryAgain onClick={onTryAgain} busy={refreshing} />}
      </div>
      <ul className="plans-grid">
        {PLANS.map((plan) => (
          <PlanCard key={plan.id} plan={plan} onBuy={() => onBuy(plan.id)} />
        ))}
      </ul>
      <p className="quiet-line">
        <Icon name="open" small />
        Buy opens your browser. You pay there, then paste your key here.
      </p>
      <div className="between plans-foot">
        <span className="t-small text2">
          Already bought?{" "}
          <button className="lnk" type="button" onClick={onEnterKey}>
            Enter your key
          </button>
        </span>
        <span className="t-cap">{VAT_NOTE}</span>
      </div>
    </section>
  );
}

/** One plan, as the design draws it: its name, its price over how often it is paid, a line
 *  about it, and Buy, which leaves the app for the browser. */
function PlanCard({ plan, onBuy }: { plan: PlanInfo; onBuy: () => void }) {
  return (
    <li className={plan.badge ? "card plan-card plan-card-best" : "card plan-card"}>
      <div className="between plan-head">
        <h2 className="settings-h">{plan.name}</h2>
        {plan.badge && <span className="chip chip-accent">{plan.badge}</span>}
      </div>
      <div>
        <p className="plan-price">{plan.price}</p>
        <p className="t-cap plan-per">{plan.per}</p>
      </div>
      <p className="t-small text2 plan-note">{plan.note}</p>
      <button className={plan.badge ? "btn btn-primary plan-buy" : "btn plan-buy"} type="button" onClick={onBuy}>
        Buy {plan.name.toLowerCase()}
        <Icon name="open" small />
      </button>
    </li>
  );
}
