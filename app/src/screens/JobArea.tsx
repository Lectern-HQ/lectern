import { openHistory } from "../api/tauri";
import { Button } from "../components/Button";
import { StatusTop } from "../components/StatusTop";
import type { AppState } from "../hooks/useApp";
import { useTries } from "../hooks/useTries";
import { shownLink } from "../job/link";
import { savedWords, waitingWords, warningsOf, type Top } from "../job/queue";
import { ProblemTop } from "./ProblemTop";
import { RunningTop } from "./RunningTop";

/** Props of a top of the home page about lectures of kind `Kind`. */
export interface TopProps<Kind extends Top["kind"]> {
  /** The app's state. */
  app: AppState;
  /** What it is about. */
  top: Extract<Top, { kind: Kind }>;
}

/** The top of the home page while it is about the list of lectures: the running one, what
 *  stopped it, or how it ended. */
export function JobArea({ app, top }: { app: AppState; top: Top }) {
  switch (top.kind) {
    case "form":
      return null;
    case "running":
      return <RunningTop app={app} top={top} />;
    case "problem":
      // Another problem is another top, so a login that still comes for this one does nothing.
      return <ProblemTop key={`${top.lecture.id} ${top.failure.kind}`} app={app} top={top} />;
    case "waiting":
      return <WaitingTop app={app} top={top} />;
    case "ready":
      return <ReadyTop app={app} top={top} />;
    default:
      return <EndedTop app={app} top={top} />;
  }
}

/** Lectures that wait for the user, after a quit or a stop. */
function WaitingTop({ app: { lectures }, top }: TopProps<"waiting">) {
  const { title, body } = waitingWords(top.count, top.why);
  const actions = (
    <>
      <Button tone="primary" onClick={lectures.go}>
        Go on
      </Button>
      <Button onClick={lectures.clear}>Clear the list</Button>
    </>
  );
  return (
    <StatusTop title={title} actions={actions}>
      {body}
    </StatusTop>
  );
}

/** The one lecture, done. */
function ReadyTop({ app: { lectures, views }, top: { lecture } }: TopProps<"ready">) {
  const { problem, attempt } = useTries();
  const read = () =>
    attempt(async (counts) => {
      const transcript = await openHistory(lecture.historyId);
      if (counts()) views.openTranscript(transcript);
    });
  const actions = (
    <>
      <Button tone="primary" onClick={read}>
        Read it
      </Button>
      <Button onClick={lectures.clear}>Transcribe another</Button>
    </>
  );
  return (
    <StatusTop
      link={shownLink(lecture.page)}
      title={lecture.title}
      share={1}
      strong="Your transcript is ready"
      problems={[...warningsOf([lecture]), ...(problem ? [problem] : [])]}
      actions={actions}
    >
      {savedWords([lecture])}
    </StatusTop>
  );
}

/** Several lectures, all done or none of them. */
function EndedTop({ app: { lectures }, top }: TopProps<"allReady" | "noneWorked">) {
  const actions = (
    <Button tone="primary" onClick={lectures.clear}>
      Transcribe another
    </Button>
  );
  if (top.kind === "noneWorked") {
    return (
      <StatusTop title={`None of the ${top.count} lectures worked`} actions={actions} alert>
        The reason is under each of them.
      </StatusTop>
    );
  }
  const { lectures: done } = top;
  return (
    <StatusTop title={`${done.length} transcripts are ready`} share={1} problems={warningsOf(done)} actions={actions}>
      {savedWords(done)}
    </StatusTop>
  );
}
