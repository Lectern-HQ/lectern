/** The list of lectures as Rust sends it, for the interface and end-to-end tests. */

import type { QueueView } from "../src/api/tauri";
import { EMPTY_QUEUE } from "../src/job/queue";
import type { JobView } from "../src/job/view";
import { waitingView } from "./jobViews";

/** The list as Rust sends it: empty but for `change`, with the first lecture's `job` while it runs. */
export function queueView(change: Partial<QueueView> = {}, job: JobView = waitingView()): QueueView {
  const view = { ...EMPTY_QUEUE, ...change };
  const [first] = view.waiting;
  return { current: view.running && first ? { id: first.id, job } : null, ...view };
}
