import type { HistoryRow } from "../api/tauri";
import { RecentList } from "../components/RecentList";
import type { AppState } from "../hooks/useApp";

/** Props of {@link LecturesArea}. */
interface Props {
  /** The app's state. */
  app: AppState;
  /** Every lecture, newest first, as `useLoaded` has them. */
  rows: HistoryRow[] | null | undefined;
}

/** The user's lectures on the home page. */
export function LecturesArea({ app: { views }, rows }: Props) {
  return <RecentList rows={rows} onRead={views.openTranscript} onSeeAll={views.openHistory} />;
}
