import { useRef, useState } from "react";

import { confirmDownloads, downloadPermission } from "../api/tauri";

/** The teacher's permission for the main screen's link, as {@link useTeacherPermission} gives it. */
export interface TeacherPermission {
  /** The site the question is about while it is open, else undefined. */
  asking?: string;
  /** The link the user said may not be downloaded, until it changes. */
  refused?: string;
  /** On Transcribe: starts at once on a site the user already confirmed, else asks. */
  request: () => void;
  /** The user's answer to the question. */
  answer: (allowed: boolean) => void;
}

/**
 * Asks once for each site whether the user has the teacher's permission to download, and
 * calls `start` when they have (docs/decisions/0011-teacher-permission-per-site.md). Rust
 * keeps the answer and refuses a job on a site not confirmed, so the window decides nothing
 * on its own: if Rust cannot read or save the answer, the job starts and Rust says why.
 */
export function useTeacherPermission(link: string, start: () => void): TeacherPermission {
  const [asking, setAsking] = useState<string>();
  const [refused, setRefused] = useState<string>();
  // While Rust answers, a second press of Transcribe does nothing, so one job starts.
  const pending = useRef(false);
  const request = () => {
    if (pending.current) return;
    pending.current = true;
    downloadPermission(link)
      .then((site) => (site.confirmed ? start() : setAsking(site.host)), start)
      .finally(() => (pending.current = false));
  };
  const answer = (allowed: boolean) => {
    setAsking(undefined);
    setRefused(allowed ? undefined : link);
    if (allowed) confirmDownloads(link).then(start, start);
  };
  return { asking, refused, request, answer };
}
