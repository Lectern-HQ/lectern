import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { PrivacyScreen } from "./PrivacyScreen";

/** The Privacy page, opened from Settings. */
export function PrivacyArea({ app }: { app: AppState }) {
  const { views, choice } = app;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <PrivacyScreen choice={choice ?? null} />
    </AppShell>
  );
}
