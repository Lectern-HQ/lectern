import type { AppState } from "../hooks/useApp";
import { TranscriptScreen } from "./TranscriptScreen";

/** The transcript page: a finished job's, or one opened from the list. */
export function TranscriptArea({ app }: { app: AppState }) {
  const { views, jobs, leaveJob } = app;
  const { transcript } = views;
  if (!transcript) return null;
  /** Once its transcript was read, a finished job leaves the home page. */
  const onBack = () => {
    if (jobs.state?.transcript === transcript) leaveJob();
    views.back();
  };
  return <TranscriptScreen transcript={transcript} back={{ label: views.backLabel, onBack }} />;
}
