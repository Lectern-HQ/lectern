import type { AppState } from "../hooks/useApp";
import { isAll } from "../job/queue";
import { TranscriptScreen } from "./TranscriptScreen";

/** The transcript page: of a lecture just done, or one opened from the list. */
export function TranscriptArea({ app }: { app: AppState }) {
  const { views, lectures } = app;
  const { transcript } = views;
  if (!transcript) return null;
  /** Once its transcript was read, a lecture that was just done leaves the top of the home page. */
  const onBack = () => {
    if (isAll(lectures.queue, transcript.historyId)) lectures.clear();
    views.back();
  };
  return <TranscriptScreen transcript={transcript} back={{ label: views.backLabel, onBack }} />;
}
