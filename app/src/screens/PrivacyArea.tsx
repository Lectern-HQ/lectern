import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { PrivacyScreen } from "./PrivacyScreen";

/** The Privacy page, opened from Settings. */
export function PrivacyArea({ app: { views } }: { app: AppState }) {
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <PrivacyScreen />
    </AppShell>
  );
}
