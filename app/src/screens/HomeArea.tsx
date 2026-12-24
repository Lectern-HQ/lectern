import { useEffect, useRef, type RefObject } from "react";

import { AppShell } from "../components/AppShell";
import { Button } from "../components/Button";
import { FirstSteps } from "../components/FirstSteps";
import { Icon } from "../components/Icons";
import { DidNotWork, NextLectures } from "../components/QueueLists";
import type { AppState } from "../hooks/useApp";
import { transcribing } from "../hooks/useQueue";
import { sentence } from "../job/messages";
import { endedLine, nextLectures, topOf, type Top } from "../job/queue";
import { JobArea } from "./JobArea";
import { LecturesArea } from "./LecturesArea";
import { TranscribeScreen } from "./TranscribeScreen";

/** The home page: the lecture that runs or ended, those that wait, the link form, those that did
 *  not work, and the user's lectures. Each keeps its place, so none is drawn anew as the list
 *  starts and ends. */
export function HomeArea({ app }: { app: AppState }) {
  const { lectures, draft } = app;
  const { queue, problem, remove } = lectures;
  const top = topOf(queue, lectures.starting);
  // The one lecture the top is about is not said twice.
  const skipped = top.kind === "problem" && top.waiting === 0 ? [] : queue.didNotWork;
  const page = useFocusOnTop(top, `${draft.link === ""} ${queue.waiting.length} ${queue.didNotWork.length}`);
  return (
    <AppShell actions={<HomeActions app={app} top={top} />}>
      <p className="sr-only" role="status">
        {endedLine(top)}
      </p>
      <div className="home-status" ref={page} tabIndex={-1}>
        <JobArea app={app} top={top} />
      </div>
      {[problem, queue.saveError && sentence(queue.saveError)].map(
        (reason) =>
          reason && (
            <p className="problem step-problem" role="alert" key={reason}>
              {reason}
            </p>
          ),
      )}
      <NextLectures lectures={nextLectures(queue, top)} onRemove={remove} />
      <TranscribeScreen app={app} top={top}>
        {(untouched) => (
          <>
            <DidNotWork lectures={skipped} onRemove={remove} />
            <LecturesArea app={app} empty={untouched && <FirstSteps licence={app.licence.licence} />} />
          </>
        )}
      </TranscribeScreen>
    </AppShell>
  );
}

/** A ref for the top of the page: when `top` or what else `changed` took the button with the
 *  focus away, the focus goes there, or to the link field while the page is the form. */
function useFocusOnTop(top: Top, changed: string): RefObject<HTMLDivElement | null> {
  const page = useRef<HTMLDivElement>(null);
  const about = "lecture" in top ? `${top.kind} ${top.lecture.id}` : top.kind;
  const first = useRef(true);
  useEffect(() => {
    // When the page opens, `AppShell` and the link field say where the focus goes.
    if (first.current) {
      first.current = false;
      return;
    }
    if (document.activeElement !== document.body) return;
    const field = about === "form" && page.current?.parentElement?.querySelector<HTMLElement>(".link-field input");
    (field || page.current)?.focus();
  }, [about, changed]);
  return page;
}

/** The home header's buttons: a newer version, when one can be installed now, and Settings.
 *  An update restarts the app, so it is not offered while the page is about lectures. */
function HomeActions({ app: { lectures, updates, views }, top }: { app: AppState; top: Top }) {
  const { status, progress, problem, install } = updates;
  const free = top.kind === "form" && !transcribing(lectures);
  const version = free && !progress && !problem && status?.kind === "available" ? status.version : undefined;
  return (
    <>
      {version && (
        <Button tone="quiet" onClick={install}>
          Update to {version}
        </Button>
      )}
      <Button tone="quiet" className="head-soft" onClick={views.openSettings}>
        <Icon name="settings" />
        Settings
      </Button>
    </>
  );
}
