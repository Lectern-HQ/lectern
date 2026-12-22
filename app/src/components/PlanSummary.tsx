import { useState, type ReactNode } from "react";

import type { PlanView } from "../api/tauri";
import { APP_NAME } from "../job/messages";
import { planName } from "../job/plans";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

/** Props of {@link PlanSummary}. */
interface Props {
  /** The saved key's plan, as Rust has it. */
  plan: PlanView;
  /** The line under the plan's name: when it ends or renews, or that it ended. */
  line: string;
  /** Opens the page to manage or cancel the plan; without it there is no such link. */
  onManage?: () => void;
  /** Has Rust remove the key, after the user confirmed. */
  onRemove: () => void;
  /** Shown between the plan and Remove key, such as the buttons after a plan ended. */
  children?: ReactNode;
}

/** The plan a saved key gives, with Active or Ended, its email address, the manage link and
 *  Remove key. Removing asks first, since it puts the app back on the free lectures. */
export function PlanSummary({ plan, line, onManage, onRemove, children }: Props) {
  const [asking, setAsking] = useState(false);
  return (
    <section className="card plan-summary" aria-label="Your plan">
      <div className="plan-head">
        <h2 className="settings-h">{planName(plan.plan)} plan</h2>
        <span className={plan.ended ? "chip" : "chip chip-accent"}>{plan.ended ? "Ended" : "Active"}</span>
      </div>
      <p className="t-small text2">{line}</p>
      {!plan.ended && (
        <p className="t-small">
          <span className="text2">Email</span> {plan.email}
        </p>
      )}
      {onManage && (
        <button className="lnk t-small plan-manage" type="button" onClick={onManage}>
          Manage or cancel your plan
        </button>
      )}
      {children}
      <div>
        <Button tone="quiet" onClick={() => setAsking(true)}>
          Remove key
        </Button>
      </div>
      {asking && (
        <Dialog
          title="Remove this key?"
          actions={[
            { label: "Keep key", onClick: () => setAsking(false) },
            {
              label: "Remove key",
              tone: "danger",
              onClick: () => {
                setAsking(false);
                onRemove();
              },
            },
          ]}
          onClose={() => setAsking(false)}
        >
          {`${APP_NAME} goes back to the free lectures and this computer is freed, so the key can be used on another. Your transcripts stay. You can enter the key again later.`}
        </Dialog>
      )}
    </section>
  );
}
