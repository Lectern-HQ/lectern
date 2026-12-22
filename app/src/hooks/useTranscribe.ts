import { useState } from "react";

import { logInInside, type LicenceView } from "../api/tauri";
import { nextStep, type Step } from "../job/nextStep";
import type { LinkCheckState } from "./useLinkCheck";
import type { LoginBrowser } from "./useLoginBrowser";
import { useOnce, useTries } from "./useTries";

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
  browser: LoginBrowser;
  /** Adds the lecture to the list, which starts or goes on to it. Rejects with why not. */
  start: () => Promise<void>;
}

/** The way from Transcribe to the job. */
export interface Transcribe {
  /** What the user must do first, once Transcribe was pressed. */
  step?: Step;
  /** Whether Transcribe was pressed without the tick. */
  missed: boolean;
  /** Why the last way on did not work, as a sentence. */
  problem?: string;
  /** Transcribe or Add: says what is missing, shows the step that comes first, or starts the job. */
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

/** Takes the user from Transcribe to the job, one step at a time. The job starts only after
 *  the tick for this very link. */
export function useTranscribe({ link, allowed, licence, linkCheck, browser, start }: Needs): Transcribe {
  const [step, setStep] = useState<Step>();
  const [missed, setMissed] = useState(false);
  const { problem, end, attempt } = useTries();
  const once = useOnce();
  const leave = () => {
    end();
    setMissed(false);
    setStep(undefined);
  };
  /** Adds the lecture once, however often the button is pressed, and leaves the step. */
  const begin = () =>
    once(async () => {
      await start();
      leave();
    });
  const press = () => {
    const next = nextStep(allowed, licence, linkCheck.check);
    if (next === "wait") return;
    setMissed(next === "tick");
    if (next === "start") attempt(begin);
    else if (next !== "tick") setStep(next);
  };
  /** Starts the job if the login window closed with a login. */
  const openLogin = async (counts: () => boolean) => {
    if ((await logInInside(link)) && counts()) await begin();
  };
  const instead = async (counts: () => boolean) => {
    const refused = await browser.turn(false);
    if (refused !== undefined) throw refused;
    if (!counts()) return;
    linkCheck.checkAgain();
    setStep("logIn");
    await openLogin(counts);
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
    goOn: () => attempt(begin),
    leave,
  };
}
