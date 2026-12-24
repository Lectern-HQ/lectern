import type { ReactNode } from "react";

import { BrowserLoginLink } from "../components/BrowserLoginLink";
import { Button } from "../components/Button";
import { DownloadLatest } from "../components/DownloadLatest";
import { NeedsPlan } from "../components/NeedsPlan";
import { OpenAccessSettings } from "../components/OpenAccessSettings";
import { StatusTop } from "../components/StatusTop";
import type { AppState } from "../hooks/useApp";
import { failureMessage, type FailureButton, type FailureButtonAction } from "../job/failures";
import { shownLink } from "../job/link";
import type { TopProps } from "./JobArea";

/** The look of a failure's buttons, in order; the last for any after these. */
const TONES = ["primary", "outline", "quiet"] as const;

/** The ways out that leave the lecture. */
const LEAVES: ReadonlySet<FailureButtonAction> = new Set(["pasteLink", "backToLectures"]);

/** What each way out does; the page shows the others another way. */
type WaysOut = Partial<Record<FailureButtonAction, () => void>>;

/** Why the first lecture did not work, with the ways out `app/shared/failures.json` gives. */
export function ProblemTop({ app, top }: TopProps<"problem">) {
  const { lectures, problemLogin, views } = app;
  const { lecture, failure, waiting } = top;
  const { problem } = problemLogin;
  const goOn = () => (waiting ? lectures.go() : lectures.again(lecture));
  const link = shownLink(lecture.link);
  const { title, body, buttons } = failureMessage(failure, waiting);
  // A single lecture is never a dead end: there is always a way to another link.
  const leave = waiting <= 1 && !buttons.some(({ action }) => LEAVES.has(action)) && (
    <Button key="leave" tone="quiet" onClick={lectures.clear}>
      Paste another link
    </Button>
  );
  if (failure.kind === "noPlan") return <NoPlanTop app={app} link={link} onGoOn={goOn} leave={leave} />;
  const does: WaysOut = {
    logIn: () => problemLogin.logIn(lecture.link, goOn),
    tryAgain: goOn,
    chooseFolder: views.openSettings,
    useAnotherBrowser: views.openBrowserSettings,
    pasteLink: lectures.clear,
    backToLectures: lectures.clear,
  };
  const actions = [buttons.map((button, at) => wayOut(button, at, does, waiting)), leave];
  const alert = failure.kind !== "cancelled";
  return (
    <>
      <StatusTop link={link} title={title} problems={problem ? [problem] : []} actions={actions} alert={alert}>
        {body}
      </StatusTop>
      {buttons
        .filter(({ action }) => action === "useBrowserLogin")
        .map(({ action, label }) => (
          <BrowserLoginLink key={action} onClick={views.openBrowserSettings}>
            {label}
          </BrowserLoginLink>
        ))}
    </>
  );
}

/** The button for `action`, the `at`th of its failure; none for an action the page shows another
 *  way. With several lectures `waiting`, leaving says that all their links go. */
function wayOut({ action, label }: FailureButton, at: number, does: WaysOut, waiting: number): ReactNode {
  if (action === "openSystemSettings") return <OpenAccessSettings key={action} />;
  if (action === "downloadApp") return <DownloadLatest key={action} primary />;
  if (!does[action]) return null;
  return (
    <Button key={action} tone={TONES[Math.min(at, TONES.length - 1)]} onClick={does[action]}>
      {waiting > 1 && LEAVES.has(action) ? "Clear the list" : label}
    </Button>
  );
}

/** Props of {@link NoPlanTop}. */
interface NoPlanProps {
  /** The app's state. */
  app: AppState;
  /** The lecture's link, as `shownLink` gives it. */
  link: string;
  /** Goes on with the list. */
  onGoOn: () => void;
  /** The way to another link. */
  leave: ReactNode;
}

/** After Rust refused the lecture for want of a plan: why, as the licence says once it is read
 *  again, and Go on once a plan covers it. */
function NoPlanTop({ app: { licence, views }, link, onGoOn, leave }: NoPlanProps) {
  if (licence.licence?.mayTranscribe === false) {
    return (
      <NeedsPlan
        link={link}
        licence={licence.licence}
        onSeePlans={views.openPlans}
        onEnterKey={views.openLicenceSettings}
        onTryAgain={onGoOn}
        other={leave}
      />
    );
  }
  const { title, body } = failureMessage({ kind: "noPlan" });
  const actions = (
    <>
      <Button tone="primary" onClick={onGoOn}>
        Go on
      </Button>
      {leave}
    </>
  );
  if (licence.licence && !licence.refreshing && !licence.stale) {
    return (
      <StatusTop link={link} title="You can go on" actions={actions}>
        Your plan or a free lecture covers this lecture now.
      </StatusTop>
    );
  }
  return (
    <StatusTop link={link} title={title} actions={actions} alert>
      {body}
    </StatusTop>
  );
}
