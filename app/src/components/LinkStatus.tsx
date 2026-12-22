import type { LinkCheck, LinkProblem } from "../api/tauri";
import { sentence } from "../job/messages";
import { Icon, type IconName } from "./Icons";
import { Loading } from "./Loading";

/** An example of a lecture link, shown before the first transcript. */
const EXAMPLE_LINK = "https://mediaserver.unige.ch/play/311754";

/** Props of {@link LinkStatus}. */
interface Props {
  /** The link as typed, trimmed. */
  link: string;
  /** Rust's check of the link: `undefined` while checking, `null` when it failed. */
  check: LinkCheck | null | undefined;
  /** Whether to show an example link while the field is empty (nothing transcribed yet). */
  example?: boolean;
}

/** The line under the link: the link check (checking, fine or why not), or an example link
 *  before the first transcript. */
export function LinkStatus({ link, check, example }: Props) {
  if (!link) return example ? <p className="t-cap link-status">Example: {EXAMPLE_LINK}</p> : null;
  if (check === undefined) return <Loading>Checking the link…</Loading>;
  if (check === null) return null;
  if (check.kind === "usable") return <Line icon="check" text="The link looks fine." />;
  return (
    <Line
      icon="warning"
      text={`${problemWords(check.problem)} Paste the address from the top bar of your browser.`}
      alert
    />
  );
}

/** What the window says for each kind of link problem, the first sentence of the line. */
function problemWords(problem: LinkProblem): string {
  return problem.kind === "notALink" ? "This is not a link." : sentence(problem.reason);
}

/** One status line with its icon; an alert for problems. */
function Line({ icon, text, alert }: { icon: IconName; text: string; alert?: boolean }) {
  return (
    <p className="quiet-line link-status" role={alert ? "alert" : undefined}>
      <Icon name={icon} small />
      {text}
    </p>
  );
}
