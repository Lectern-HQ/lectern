import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { useHistory } from "../hooks/useHistory";
import { HistoryScreen } from "./HistoryScreen";

/** The History page, loaded from Rust each time it is shown. It stays until the home page
 *  lists every lecture itself. */
export function HistoryArea({ app }: { app: AppState }) {
  const { views } = app;
  return (
    <AppShell back={{ label: views.backLabel, onBack: views.back }}>
      <HistoryScreen history={useHistory(views.openTranscript)} />
    </AppShell>
  );
}
