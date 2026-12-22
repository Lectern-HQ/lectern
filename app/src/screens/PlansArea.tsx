import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { PlansScreen } from "./PlansScreen";

/** The Plans page, opened from Settings and wherever a plan is needed. */
export function PlansArea({ app }: { app: AppState }) {
  const { views, licence } = app;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <PlansScreen
        licence={licence.licence}
        onOpen={licence.open}
        onEnterKey={views.openLicenceSettings}
        onTryAgain={licence.refresh}
        refreshing={licence.refreshing}
      />
    </AppShell>
  );
}
