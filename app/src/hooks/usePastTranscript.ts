import { useState } from "react";

import { openHistory, type Transcript } from "../api/tauri";
import { sentence } from "../job/messages";

/** Reading a transcript made before, and why that last failed. */
export interface PastTranscript {
  /** Why the last call failed, as a sentence, if it did. */
  problem?: string;
  /** Has Rust read transcript `id` back, then calls `then` with it. */
  open: (id: number, then: (transcript: Transcript) => void) => void;
  /** Shows why a call to Rust failed. */
  report: (reason: unknown) => void;
  /** Clears the problem before a new action. */
  clear: () => void;
}

/** Opens past transcripts from Rust for History and the Recent list, one way for both. */
export function usePastTranscript(): PastTranscript {
  const [problem, setProblem] = useState<string>();
  const report = (reason: unknown) => setProblem(sentence(reason));
  return {
    problem,
    report,
    clear: () => setProblem(undefined),
    open: (id, then) => {
      setProblem(undefined);
      openHistory(id).then(then, report);
    },
  };
}
