import { useLayoutEffect } from "react";

import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { hasActivePlan } from "../job/licence";
import { PlansScreen } from "./PlansScreen";

/** The Plans page, opened from Settings and wherever a plan is needed. Once a plan is active
 *  there is nothing to buy: Settings shows it, with the way back leading home. */
export function PlansArea({ app }: { app: AppState }) {
  const { views, licence } = app;
  const active = !!licence.licence && hasActivePlan(licence.licence);
  useLayoutEffect(() => {
    if (!active) return;
    views.home();
    views.openLicenceSettings();
  }, [active, views]);
  if (active) return null;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <PlansScreen onBuy={licence.open} onActivate={licence.activate} />
    </AppShell>
  );
}
