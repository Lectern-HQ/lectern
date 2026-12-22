import type { PlanId } from "../api/tauri";
import { Button } from "../components/Button";
import { KeyEntry } from "../components/KeyEntry";
import { PLANS, VAT_NOTE, type PlanInfo } from "../job/plans";

/** Props of {@link PlansScreen}. */
interface Props {
  /** Has Rust open a plan's payment page in the browser: payment never happens in the app. */
  onBuy: (plan: PlanId) => void;
  /** Has Rust check and save a key; resolves to Rust's words if it refused it. */
  onActivate: (key: string) => Promise<string | undefined>;
  /** Whether the page opens at the key field. */
  atKey: boolean;
}

/** The three plans, each with Buy, and the field for the key the user gets after paying. */
export function PlansScreen({ onBuy, onActivate, atKey }: Props) {
  return (
    <>
      <h1 className="page-title">Choose a plan</h1>
      <p className="plans-sub">Your transcripts stay yours, with or without one.</p>
      <ul className="plan-list">
        {PLANS.map((plan) => (
          <PlanRow key={plan.id} plan={plan} onBuy={() => onBuy(plan.id)} />
        ))}
      </ul>
      <p className="plans-terms">{`You pay in your browser. Plans renew until you stop them. ${VAT_NOTE}`}</p>
      <KeyEntry label="Already bought? Paste your key" onActivate={onActivate} arrive={atKey} />
    </>
  );
}

/** One plan: its name over a line about it, its price over how often it is paid, and Buy. */
function PlanRow({ plan, onBuy }: { plan: PlanInfo; onBuy: () => void }) {
  return (
    <li className="plan-row">
      <div className="plan-text">
        <h2>{plan.name}</h2>
        <p>{plan.note}</p>
      </div>
      <div className="plan-cost">
        <p className="plan-price">{plan.price}</p>
        <span className="plan-per">{plan.per}</span>
      </div>
      <Button
        className="plan-buy"
        tone={plan.best ? "primary" : "outline"}
        aria-label={`Buy ${plan.name.toLowerCase()}`}
        onClick={onBuy}
      >
        Buy
      </Button>
    </li>
  );
}
