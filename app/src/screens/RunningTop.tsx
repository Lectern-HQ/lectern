import { useState } from "react";

import { Button } from "../components/Button";
import { StatusTop } from "../components/StatusTop";
import { StopDialog } from "../components/StopDialog";
import { useLiveJob } from "../hooks/useLiveJob";
import { shownLink } from "../job/link";
import { runningLine } from "../job/queue";
import { runningWords } from "../job/view";
import type { TopProps } from "./JobArea";

/** The lecture being transcribed: how far it is, and Stop. The only part of the page drawn again
 *  with each measure Rust sends. */
export function RunningTop({ app: { lectures }, top }: TopProps<"running">) {
  const { lecture, number, count } = top;
  const job = useLiveJob(lectures.live, lecture.id);
  const { share, progress, stage, detail } = runningWords(job);
  // The lecture the question is about: it closes once that one has ended.
  const [asked, setAsked] = useState<number>();
  const close = () => setAsked(undefined);
  return (
    <>
      <StatusTop
        link={shownLink(lecture.link)}
        title={job?.title ?? "Your lecture"}
        share={share}
        strong={progress}
        actions={<Button onClick={() => setAsked(lecture.id)}>Stop</Button>}
      >
        {runningLine(stage, detail, number, count)}
      </StatusTop>
      <p className="sr-only" role="status">
        {runningLine(stage, undefined, number, count)}
      </p>
      {asked === lecture.id && (
        <StopDialog
          lectures={lectures.queue.waiting.length}
          onStopOne={() => {
            close();
            lectures.stopOne(lecture.id);
          }}
          onStopAll={() => {
            close();
            lectures.stopAll();
          }}
          onKeep={close}
        />
      )}
    </>
  );
}
