import { useEffect, useRef, useState } from "react";

import { logInInside, type LicenceView } from "../api/tauri";
import { sentence } from "../job/messages";
import { nextStep, type Step } from "../job/nextStep";
import type { BrowserLoginChoice } from "./useBrowserLogin";
import type { LinkCheckState } from "./useLinkCheck";

/** What {@link useTranscribe} works with. */
interface Needs {
  /** The link, trimmed. */
  link: string;
  /** Whether the user ticked that the teacher allows downloading this link's recording. */
  allowed: boolean;
  /** The licence as Rust has it. */
  licence: LicenceView | null | undefined;
  /** The link's check. */
  linkCheck: LinkCheckState;
  /** Whether a browser's login is read. */
  browserLogin: BrowserLoginChoice;
  /** Starts the job. */
  start: () => void;
}

/** The way from Transcribe to the job. */
export interface Transcribe {
  /** What the user must do first, once Transcribe was pressed. */
  step?: Step;
  /** Whether Transcribe was pressed without the tick. */
  missed: boolean;
  /** Why the last way on did not work, as a sentence. */
  problem?: string;
  /** Transcribe: says what is missing, shows the step that comes first, or starts the job. */
  press: () => void;
  /** Opens the login window on the link's site, and starts the job once the user logged in. */
  logIn: () => void;
  /** Has the app read no browser from now on, then does `logIn`. */
  logInInstead: () => void;
  /** Goes on with the browser's login. */
  goOn: () => void;
  /** Leaves the step, for another link. A login that still comes starts nothing. */
  leave: () => void;
}

/** What a step says went wrong, and which try is the current one, so that an answer to an
 *  earlier one, or after the page is gone, does nothing. */
function useTries() {
  const [problem, setProblem] = useState<string>();
  const current = useRef(0);
  const end = () => {
    current.current += 1;
    setProblem(undefined);
  };
  useEffect(
    () => () => {
      current.current += 1;
    },
    [],
  );
  /** Runs `work`; gives it a way to ask whether it still counts, and shows why it failed. */
  const attempt = (work: (counts: () => boolean) => Promise<void>) => {
    const mine = current.current;
    const counts = () => current.current === mine;
    setProblem(undefined);
    work(counts).catch((reason: unknown) => counts() && setProblem(sentence(reason)));
  };
  return { problem, end, attempt };
}

/** Takes the user from Transcribe to the job, one step at a time. The job starts only after
 *  the tick for this very link. */
export function useTranscribe({ link, allowed, licence, linkCheck, browserLogin, start }: Needs): Transcribe {
  const [step, setStep] = useState<Step>();
  const [missed, setMissed] = useState(false);
  const { problem, end, attempt } = useTries();
  const press = () => {
    const next = nextStep(allowed, licence, linkCheck.check);
    if (next === "wait") return;
    setMissed(next === "tick");
    if (next === "start") start();
    else if (next !== "tick") setStep(next);
  };
  /** Starts the job if the login window closed with a login. */
  const openLogin = async (counts: () => boolean) => {
    if ((await logInInside(link)) && counts()) start();
  };
  const instead = async (counts: () => boolean) => {
    const refused = await browserLogin.choose(false);
    if (refused !== undefined) throw refused;
    if (!counts()) return;
    linkCheck.checkAgain();
    setStep("logIn");
    await openLogin(counts);
  };
  const leave = () => {
    end();
    setMissed(false);
    setStep(undefined);
  };
  // A plan bought, or a key entered, since: the form is back, ready to go on.
  const covered = step === "needsPlan" && licence?.mayTranscribe !== false;
  return {
    step: covered ? undefined : step,
    missed: missed && !allowed,
    problem,
    press,
    logIn: () => attempt(openLogin),
    logInInstead: () => attempt(instead),
    goOn: start,
    leave,
  };
}
