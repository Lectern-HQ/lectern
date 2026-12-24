import { useEffect, useState } from "react";

import { logInInside } from "../api/tauri";
import { problemId, topOf } from "../job/queue";
import type { Lectures } from "./useQueue";
import { useTries } from "./useTries";

/** The login a stopped lecture asks for. */
export interface ProblemLogin {
  /** Why the login window could not open, as a sentence. */
  problem?: string;
  /** How many logins were made this way: a link checked before the last one is checked again. */
  made: number;
  /** Opens the login window on the site of `link`, and calls `goOn` once the user logged in. */
  logIn: (link: string, goOn: () => void) => void;
}

/** The login made from a lecture's problem. The app keeps it, not the page, so the list goes on
 *  by itself also when another page shows by then. Once the problem is gone, or is another one, a
 *  login that still comes starts nothing. */
export function useProblemLogin({ queue, starting }: Lectures): ProblemLogin {
  const [made, setMade] = useState(0);
  const { problem, end, attempt } = useTries();
  const about = problemId(topOf(queue, starting));
  useEffect(() => end, [about]);
  const logIn: ProblemLogin["logIn"] = (link, goOn) =>
    attempt(async (counts) => {
      if (!(await logInInside(link))) return;
      setMade((n) => n + 1);
      if (counts()) goOn();
    });
  return { problem, made, logIn };
}
