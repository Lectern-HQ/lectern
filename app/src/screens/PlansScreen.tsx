import type { LicenceView, PlanId, PlanPage } from "../api/tauri";
import { Icon } from "../components/Icons";
import { TryAgain } from "../components/TryAgain";
import { useFocusOnAccess } from "../hooks/useFocusOnAccess";
import { hasActivePlan, KEYCHAIN_HINT, plansSummary } from "../job/licence";
import { PLANS, VAT_NOTE, type PlanInfo } from "../job/plans";

/** Props of {@link PlansScreen}. */
interface Props {
  /** The licence as Rust has it, for the free lectures or the active plan; null outside the app. */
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

/** The plan an active key gives, or null without a key or once its plan ended. */
function activePlan(licence: LicenceView | null | undefined): PlanId | null {
  return licence?.plan && hasActivePlan(licence) ? licence.plan.plan : null;
}

/** Whether the plan `id` can be bought beside the active plan `current`: any plan without
 *  one, the others beside Monthly or Yearly, and none beside Lifetime. */
function offersBuy(id: PlanId, current: PlanId | null): boolean {
  return current === null || (current !== "lifetime" && id !== current);
}

/** The three plans, each with Buy, which opens the payment page in the browser: payment
 *  never happens in the app. While a plan is active its card says so, without Buy, and
 *  nothing is offered beside Lifetime. The sidebar leads here, so there is no Back. */
export function PlansScreen({ licence, onBuy, onEnterKey, onTryAgain, refreshing }: Props) {
  const title = useFocusOnAccess<HTMLHeadingElement>(licence?.keychainUnreadable);
  const keychain = licence?.keychainUnreadable;
  const current = activePlan(licence);
  return (
    <section className="plans screen-col" aria-labelledby="plans-title">
      <div>
        <h1 className="t-display plans-title" id="plans-title" ref={title} tabIndex={-1}>
          Choose a plan
        </h1>
        <p className="t-small text2 plans-sub">
          {licence ? `${plansSummary(licence)} ` : ""}
          {keychain ? `${KEYCHAIN_HINT} ` : ""}Pick the plan that fits how you study. Your transcripts stay yours.
        </p>
        {keychain && <TryAgain onClick={onTryAgain} busy={refreshing} />}
      </div>
      <ul className="plans-grid">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            current={plan.id === current}
            onBuy={offersBuy(plan.id, current) ? () => onBuy(plan.id) : undefined}
          />
        ))}
      </ul>
      {current !== "lifetime" && (
        <p className="quiet-line">
          <Icon name="open" small />
          Buy opens your browser. Pay there, then paste your key here.
        </p>
      )}
      <div className="between plans-foot">
        {current === null ? <EnterKeyLine onEnterKey={onEnterKey} /> : <span />}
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
  /** Whether it is the active plan, which shows `Your plan` in place of its badge. */
  current: boolean;
  /** Opens its payment page; without it the card has no Buy. */
  onBuy?: () => void;
}

/** One plan, as the design draws it: its name, its price over how often it is paid, a line
 *  about it, and Buy, which leaves the app for the browser. The same markup is a card, or a
 *  row with the short note and a small Buy at the smallest window sizes (screens.css). */
function PlanCard({ plan, current, onBuy }: PlanCardProps) {
  const chip = current ? "Your plan" : plan.badge;
  return (
    <li className={plan.badge ? "card plan-card plan-card-best" : "card plan-card"}>
      <div className="between plan-head">
        <h2 className="settings-h">{plan.name}</h2>
        {chip && <span className="chip chip-accent">{chip}</span>}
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
