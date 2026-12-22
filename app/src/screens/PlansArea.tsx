import { useLayoutEffect, useState } from "react";

import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { hasActivePlan } from "../job/licence";
import { PlansScreen } from "./PlansScreen";

/** The Plans page, opened from Settings and wherever a plan is needed. Once a plan is active
 *  or a key was accepted, Settings shows it, with the way back leading home. */
export function PlansArea({ app }: { app: AppState }) {
  const { views, licence } = app;
  // An accepted key's plan may have ended already, so being active is not enough to go by.
  const [accepted, setAccepted] = useState(false);
  const done = accepted || (!!licence.licence && hasActivePlan(licence.licence));
  const activate = async (key: string) => {
    const refused = await licence.activate(key);
    if (refused === undefined) setAccepted(true);
    return refused;
  };
  useLayoutEffect(() => {
    if (!done) return;
    views.home();
    views.openLicenceSettings();
  }, [done, views]);
  if (done) return null;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <PlansScreen onBuy={licence.open} onActivate={activate} atKey={views.plansAtKey} />
    </AppShell>
  );
}
