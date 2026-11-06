import type { LicenceView, PlanPage, PlanView } from "../api/tauri";
import { Icon } from "../components/Icons";
import { TryAgain } from "../components/TryAgain";
import { YourPlan } from "../components/YourPlan";
import { useFocusOnAccess } from "../hooks/useFocusOnAccess";
import { freeSummary, hasActivePlan, KEYCHAIN_HINT, renews } from "../job/licence";
import { PLANS, VAT_NOTE, type PlanInfo } from "../job/plans";

/** Props of {@link PlansScreen}. */
interface Props {
  /** The licence as Rust has it, for the free lectures or the active plan; null outside the app. */
  licence: LicenceView | null | undefined;
  /** Has Rust open a plan's payment page, or the page to manage the active plan, in the browser. */
  onOpen: (page: PlanPage) => void;
  /** Goes to Settings' Licence tab, where the key is entered and kept. */
  onEnterKey: () => void;
  /** Has Rust read the licence again, after the Keychain could not be read. */
  onTryAgain?: () => void;
  /** Whether Rust is reading the licence again. */
  refreshing?: boolean;
}

/** The plan an active key gives, or null without a key or once its plan ended. */
function activePlan(licence: LicenceView | null | undefined): PlanView | null {
  return licence?.plan && hasActivePlan(licence) ? licence.plan : null;
}

/** While a plan is active, that plan and the way to manage it, with nothing to buy. Without
 *  one, or once it ended, the three plans, each with Buy, which opens the payment page in the
 *  browser: payment never happens in the app. The sidebar leads here, so there is no Back. */
export function PlansScreen({ licence, onOpen, onEnterKey, onTryAgain, refreshing }: Props) {
  const title = useFocusOnAccess<HTMLHeadingElement>(licence?.keychainUnreadable);
  const keychain = licence?.keychainUnreadable;
  const current = activePlan(licence);
  if (current) {
    const onManage = renews(current) ? () => onOpen("manage") : undefined;
    return <YourPlan plan={current} notice={licence?.notice ?? null} onManage={onManage} onOpenLicence={onEnterKey} />;
  }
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
          <PlanCard key={plan.id} plan={plan} onBuy={() => onOpen(plan.id)} />
        ))}
      </ul>
      <p className="quiet-line">
        <Icon name="open" small />
        Buy opens your browser. Pay there, then paste your key here.
      </p>
      <div className="between plans-foot">
        <EnterKeyLine onEnterKey={onEnterKey} />
        <span className="t-cap">{VAT_NOTE}</span>
      </div>
    </section>
  );
}

/** `Already bought? Enter your key`, which leads to the key field in Settings. */
function EnterKeyLine({ onEnterKey }: { onEnterKey: () => void }) {
  return (
    <span className="t-small text2">
      Already bought?{" "}
      <button className="lnk" type="button" onClick={onEnterKey}>
        Enter your key
      </button>
    </span>
  );
}

/** Props of {@link PlanCard}. */
interface PlanCardProps {
  /** The plan, as the design draws it. */
  plan: PlanInfo;
  /** Opens its payment page; without it the card has no Buy. */
  onBuy?: () => void;
}

/** One plan, as the design draws it: its name, its price over how often it is paid, a line
 *  about it, and Buy, which leaves the app for the browser. The same markup is a card, or a
 *  row with the short note and a small Buy at the smallest window sizes (screens.css). */
function PlanCard({ plan, onBuy }: PlanCardProps) {
  return (
    <li className={plan.badge ? "card plan-card plan-card-best" : "card plan-card"}>
      <div className="between plan-head">
        <h2 className="settings-h">{plan.name}</h2>
        {plan.badge && <span className="chip chip-accent">{plan.badge}</span>}
      </div>
      <p className="t-cap plan-short">{plan.shortNote}</p>
      <div className="plan-cost">
        <p className="plan-price">{plan.price}</p>
        <p className="t-cap plan-per">{plan.per}</p>
      </div>
      <p className="t-small text2 plan-note">{plan.note}</p>
      {onBuy && (
        <button className={plan.badge ? "btn btn-primary plan-buy" : "btn plan-buy"} type="button" onClick={onBuy}>
          <span>
            Buy <span className="plan-buy-name">{plan.name.toLowerCase()}</span>
          </span>
          <Icon name="open" small />
        </button>
      )}
    </li>
  );
}
